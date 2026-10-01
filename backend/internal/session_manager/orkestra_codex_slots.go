package sessionmanager

// Orkestra: Codex slot selection at spawn time (PLAN A6). A Codex worker gets
// one slot's CODEX_HOME, chosen when it is spawned and persisted with the
// session so restore, agent switches and Chat launches reuse the same account.

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// EnvCodexHome is the Codex credential/config home forwarded to a session.
const EnvCodexHome = "CODEX_HOME"

// CodexSlotResolver picks ("" or "auto") or validates an explicit Codex slot.
type CodexSlotResolver interface {
	Resolve(ctx context.Context, requested string) (codexslots.Slot, error)
}

type codexSlotStore interface {
	SetSessionCodexSlot(ctx context.Context, id domain.SessionID, slotID, codexHome string) error
	GetSessionCodexSlot(ctx context.Context, id domain.SessionID) (slotID, codexHome string, ok bool, err error)
}

type orkestraCodexSlots struct {
	mu       sync.RWMutex
	resolver CodexSlotResolver
	homes    sync.Map // domain.SessionID -> string
}

// SetCodexSlots enables per-session Codex slot selection. Nil disables it.
func (m *Manager) SetCodexSlots(resolver CodexSlotResolver) {
	m.orkestra.mu.Lock()
	defer m.orkestra.mu.Unlock()
	m.orkestra.resolver = resolver
}

func (m *Manager) codexSlotResolver() CodexSlotResolver {
	m.orkestra.mu.RLock()
	defer m.orkestra.mu.RUnlock()
	return m.orkestra.resolver
}

// resolveSpawnCodexSlot returns the slot a spawn must use, or nil when slot
// selection does not apply (non-Codex harness, disabled module, or a project
// that pins CODEX_HOME itself and the caller did not ask for a slot).
func (m *Manager) resolveSpawnCodexSlot(ctx context.Context, cfg ports.SpawnConfig, projectEnv map[string]string) (*codexslots.Slot, error) {
	requested := strings.TrimSpace(cfg.CodexSlot)
	if cfg.Harness != domain.HarnessCodex {
		if requested != "" && requested != codexslots.Auto {
			return nil, fmt.Errorf("%w: slot %q, harness %s", codexslots.ErrSlotRequiresCodex, requested, cfg.Harness)
		}
		return nil, nil
	}
	resolver := m.codexSlotResolver()
	if resolver == nil {
		if requested != "" && requested != codexslots.Auto {
			return nil, fmt.Errorf("%w: slot selection is not enabled in this daemon", codexslots.ErrUnknownSlot)
		}
		return nil, nil
	}
	if requested == "" {
		for key := range projectEnv {
			if strings.EqualFold(key, EnvCodexHome) {
				return nil, nil
			}
		}
	}
	slot, err := resolver.Resolve(ctx, requested)
	if err != nil {
		return nil, err
	}
	return &slot, nil
}

// bindSpawnCodexSlot persists the chosen slot before anything launches.
func (m *Manager) bindSpawnCodexSlot(ctx context.Context, id domain.SessionID, slot *codexslots.Slot) error {
	if slot == nil {
		return nil
	}
	store, ok := m.store.(codexSlotStore)
	if !ok {
		return fmt.Errorf("session store cannot persist codex slots")
	}
	if err := store.SetSessionCodexSlot(ctx, id, slot.ID, slot.Home); err != nil {
		return err
	}
	m.orkestra.homes.Store(id, slot.Home)
	m.logger.Info("codex slot bound to session", "session", id, "slot", slot.ID)
	return nil
}

// sessionCodexHome returns the persisted slot home for a session, if any.
func (m *Manager) sessionCodexHome(id domain.SessionID) string {
	if home, ok := m.orkestra.homes.Load(id); ok {
		return home.(string)
	}
	store, ok := m.store.(codexSlotStore)
	if !ok {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, home, found, err := store.GetSessionCodexSlot(ctx, id)
	if err != nil {
		m.logger.Warn("codex slot lookup failed; session keeps the default CODEX_HOME", "session", id, "error", err)
		return ""
	}
	if !found {
		return ""
	}
	m.orkestra.homes.Store(id, home)
	return home
}

// applySessionCodexHome pins CODEX_HOME to the session's slot. It overrides
// project env on purpose: the slot was chosen for this session.
func (m *Manager) applySessionCodexHome(id domain.SessionID, env map[string]string, caseInsensitive bool) {
	if home := m.sessionCodexHome(id); home != "" {
		setProtectedEnv(env, EnvCodexHome, home, caseInsensitive)
	}
}
