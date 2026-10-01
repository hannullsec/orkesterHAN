package playbook

// Orkestra A6 × A8: playbook codex workers take their account from the Codex
// slot registry, one pick per round (codex rounds are --ephemeral, so a fix
// round does not need the previous round's home).

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/pelletier/go-toml/v2"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// CodexSlotResolver picks ("" or "auto") or validates a Codex slot.
type CodexSlotResolver interface {
	Resolve(ctx context.Context, requested string) (codexslots.Slot, error)
}

// maxQuotaWait caps one sleep while every slot is full; the pick re-reads quota after it.
const maxQuotaWait = 30 * time.Minute

func codexHomePicker(slots CodexSlotResolver, requested string) func(context.Context) (string, error) {
	return func(ctx context.Context) (string, error) {
		for {
			slot, err := slots.Resolve(ctx, requested)
			var full *codexslots.ExhaustedError
			if !errors.As(err, &full) {
				return slot.Home, err
			}
			wait := time.Until(full.RetryAt) + 30*time.Second
			if wait > maxQuotaWait {
				wait = maxQuotaWait
			}
			if wait < time.Second {
				wait = time.Second
			}
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-time.After(wait):
			}
		}
	}
}

// EnvCodexWindowsSandbox overrides the Windows sandbox mode passed to light
// codex workers ("off" passes nothing). Unset: the slot's own config.toml decides.
const EnvCodexWindowsSandbox = "ORKESTRA_CODEX_WINDOWS_SANDBOX"

// defaultCodexWindowsSandbox is used when the slot's config.toml has no
// readable [windows] sandbox: unelevated needs no UAC prompt per round.
const defaultCodexWindowsSandbox = "unelevated"

// codexWindowsSandboxArgs restores the [windows] sandbox setting that
// --ignore-user-config drops; without it workspace-write is read-only on Windows.
// codexHome is the slot the round runs in ("" = CODEX_HOME or ~/.codex).
func codexWindowsSandboxArgs(goos, codexHome string, getenv func(string) string) []string {
	if goos != "windows" {
		return nil
	}
	mode := strings.TrimSpace(getenv(EnvCodexWindowsSandbox))
	if mode == "" {
		mode = slotWindowsSandbox(codexHome, getenv)
	}
	if strings.EqualFold(mode, "off") {
		return nil
	}
	return []string{"-c", `windows.sandbox="` + mode + `"`}
}

// slotWindowsSandbox reads [windows] sandbox from <codexHome>/config.toml.
func slotWindowsSandbox(codexHome string, getenv func(string) string) string {
	if codexHome == "" {
		codexHome = getenv("CODEX_HOME")
	}
	if codexHome == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return defaultCodexWindowsSandbox
		}
		codexHome = filepath.Join(home, ".codex")
	}
	data, err := os.ReadFile(filepath.Join(codexHome, "config.toml"))
	if err != nil {
		return defaultCodexWindowsSandbox
	}
	var cfg struct {
		Windows struct {
			Sandbox string `toml:"sandbox"`
		} `toml:"windows"`
	}
	if toml.Unmarshal(data, &cfg) != nil {
		return defaultCodexWindowsSandbox
	}
	mode := strings.TrimSpace(cfg.Windows.Sandbox)
	// Only values codex accepts go on the command line; anything else is ignored.
	switch mode {
	case "elevated", "unelevated":
		return mode
	}
	return defaultCodexWindowsSandbox
}
