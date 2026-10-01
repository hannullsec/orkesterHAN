package codexappserver

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

// Orkestra D3: a missing CODEX_HOME is reported as such, not as an
// incompatible driver with a closed app-server connection.
func TestConnectRejectsMissingCodexHomeClearly(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "yok")
	_, err := (&Driver{}).connect(context.Background(), t.TempDir(), map[string]string{"CODEX_HOME": missing}, "")
	if err == nil {
		t.Fatal("connect accepted a missing CODEX_HOME")
	}
	if errors.Is(err, ports.ErrChatDriverIncompatible) || !errors.Is(err, ports.ErrChatDriverUnavailable) {
		t.Fatalf("err = %v, want ErrChatDriverUnavailable, not incompatible", err)
	}
	if !strings.Contains(err.Error(), "CODEX_HOME") || !strings.Contains(err.Error(), missing) {
		t.Fatalf("err = %v, want the missing CODEX_HOME path", err)
	}
}

func TestCheckCodexHomeAcceptsExistingOrUnset(t *testing.T) {
	if err := checkCodexHome(nil); err != nil {
		t.Fatal(err)
	}
	if err := checkCodexHome(map[string]string{"CODEX_HOME": t.TempDir()}); err != nil {
		t.Fatal(err)
	}
}
