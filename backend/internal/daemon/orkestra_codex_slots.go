package daemon

// Orkestra: wires per-worker Codex slot selection and the full-quota queue.

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/controllers"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	chatsvc "github.com/aoagents/agent-orchestrator/backend/internal/service/chat"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
	playbooksvc "github.com/aoagents/agent-orchestrator/backend/internal/service/playbook"
	sessionmanager "github.com/aoagents/agent-orchestrator/backend/internal/session_manager"
)

type codexSlotSpawner interface {
	Spawn(ctx context.Context, cfg ports.SpawnConfig) (domain.Session, int, int, error)
}

// wireCodexSlots returns nil values when ORKESTRA_CODEX_SLOTS=off.
func wireCodexSlots(ctx context.Context, sessMgr any, spawner codexSlotSpawner, factory ports.CodexAccountClientFactory, log *slog.Logger) (*codexslots.Registry, *codexslots.Queue) {
	if strings.EqualFold(strings.TrimSpace(os.Getenv(codexslots.EnvSlots)), "off") {
		log.Info("codex slots disabled", "env", codexslots.EnvSlots)
		return nil, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		log.Warn("codex slots disabled: home directory unavailable", "error", err)
		return nil, nil
	}
	var reader codexslots.QuotaReader
	if factory != nil {
		reader = codexslots.AppServerReader{Factory: factory}
	}
	registry := codexslots.NewRegistry(codexslots.DefaultSlots(home, os.Getenv), reader)
	if target, ok := sessMgr.(interface {
		SetCodexSlots(sessionmanager.CodexSlotResolver)
	}); ok {
		target.SetCodexSlots(registry)
	} else {
		log.Warn("codex slots disabled: session manager cannot bind slots")
		return nil, nil
	}
	queue := codexslots.NewQueue(ctx, func(ctx context.Context, cfg ports.SpawnConfig) (string, error) {
		sess, _, _, err := spawner.Spawn(ctx, cfg)
		if retryAt, full := controllers.CodexSlotsRetryAt(err); full {
			return "", &codexslots.ExhaustedError{RetryAt: retryAt}
		}
		return string(sess.ID), err
	}, log)
	for _, slot := range registry.Slots() {
		log.Info("codex slot configured", "slot", slot.ID, "home", slot.Home, "signed_in", codexslots.HasCredential(slot.Home))
	}
	return registry, queue
}

// optionalCodexSlots keeps a nil registry a nil interface.
func optionalCodexSlots(r *codexslots.Registry) controllers.CodexSlotLister {
	if r == nil {
		return nil
	}
	return r
}

// optionalCodexQueue keeps a nil queue a nil interface.
func optionalCodexQueue(q *codexslots.Queue) controllers.CodexSpawnQueue {
	if q == nil {
		return nil
	}
	return q
}

// optionalPlaybookSlots gives playbook codex workers the A6 slot registry.
func optionalPlaybookSlots(r *codexslots.Registry) playbooksvc.CodexSlotResolver {
	if r == nil {
		return nil
	}
	return r
}

// playbookStopTimeout bounds how long daemon shutdown waits for playbook runs
// to roll back and commit their ledger (Orkestra O5).
const playbookStopTimeout = 30 * time.Second

type codexSlotLookup interface {
	GetSessionCodexSlot(ctx context.Context, id domain.SessionID) (slotID, codexHome string, ok bool, err error)
}

// wireCodexSlotCredits persists provider-learned slot exhaustion under the data
// dir and feeds Codex Chat turn errors ("out of credits", 402, 429...) back to
// the registry, so Pick skips a slot the quota read reports as empty.
func wireCodexSlotCredits(registry *codexslots.Registry, dataDir string, sessions codexSlotLookup, log *slog.Logger) {
	if registry == nil {
		return
	}
	registry.SetStatePath(filepath.Join(dataDir, "codex-slots.json"))
	chatsvc.SetCodexProviderErrorHook(func(id domain.SessionID, message string) {
		if codexslots.ClassifyProviderError(message) == "" {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		slotID, _, ok, err := sessions.GetSessionCodexSlot(ctx, id)
		if err != nil || !ok {
			return
		}
		if reason := registry.ReportProviderError(slotID, message, nil); reason != "" {
			log.Warn("codex slot marked exhausted from provider error", "slot", slotID, "session", id, "reason", reason)
		}
	})
}
