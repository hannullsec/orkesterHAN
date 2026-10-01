package chat

import (
	"errors"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

func TestObserveCodexProviderErrorForwardsOnlyCodexErrors(t *testing.T) {
	var got []string
	SetCodexProviderErrorHook(func(id domain.SessionID, msg string) { got = append(got, string(id)+"|"+msg) })
	t.Cleanup(func() { SetCodexProviderErrorHook(nil) })

	failure := ports.NewChatProviderFailure("Your workspace is out of credits", "", nil)
	observeCodexProviderError(domain.HarnessCodex, "s1", ports.ChatEvent{Kind: ports.ChatEventError, Err: failure})
	observeCodexProviderError(domain.HarnessClaudeCode, "s2", ports.ChatEvent{Kind: ports.ChatEventError, Err: errors.New("out of credits")})
	observeCodexProviderError(domain.HarnessCodex, "s3", ports.ChatEvent{Kind: ports.ChatEventTurnCompleted})
	if len(got) != 1 || got[0] != "s1|Your workspace is out of credits" {
		t.Fatalf("hook calls = %q", got)
	}
}
