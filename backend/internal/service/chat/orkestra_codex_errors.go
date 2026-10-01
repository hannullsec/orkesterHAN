package chat

// Orkestra: forwards Codex provider turn errors to the Codex slot registry so a
// slot whose workspace is out of credits stops being picked (the quota read
// cannot see it). The hook is process-wide and set once by the daemon.

import (
	"sync/atomic"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

// CodexProviderErrorHook receives the session and the provider's error text.
type CodexProviderErrorHook func(sessionID domain.SessionID, message string)

var codexProviderErrorHook atomic.Pointer[CodexProviderErrorHook]

// SetCodexProviderErrorHook installs (or, with nil, removes) the hook.
func SetCodexProviderErrorHook(hook CodexProviderErrorHook) {
	if hook == nil {
		codexProviderErrorHook.Store(nil)
		return
	}
	codexProviderErrorHook.Store(&hook)
}

func observeCodexProviderError(harness domain.AgentHarness, sessionID domain.SessionID, event ports.ChatEvent) {
	if harness != domain.HarnessCodex || event.Err == nil {
		return
	}
	if hook := codexProviderErrorHook.Load(); hook != nil {
		(*hook)(sessionID, event.Err.Error())
	}
}
