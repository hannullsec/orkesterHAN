package agent

import (
	"context"
	"errors"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

func TestGlobalCodexSwitchDisabledByDefault(t *testing.T) {
	t.Setenv(EnvGlobalCodexSwitch, "")
	_, err := (&Service{}).StartCodexAccountSwitch(context.Background(), ports.CodexAccountSwitchConfig{TargetAccountID: "x", IdempotencyKey: "k"})
	var api *apierr.Error
	if !errors.As(err, &api) || api.Code != "CODEX_GLOBAL_SWITCH_DISABLED" {
		t.Fatalf("err = %v, want CODEX_GLOBAL_SWITCH_DISABLED", err)
	}
	t.Setenv(EnvGlobalCodexSwitch, "on")
	if _, err := (&Service{}).StartCodexAccountSwitch(context.Background(), ports.CodexAccountSwitchConfig{}); errors.As(err, &api) && api.Code == "CODEX_GLOBAL_SWITCH_DISABLED" {
		t.Fatal("explicit opt-in still disabled the switch")
	}
}
