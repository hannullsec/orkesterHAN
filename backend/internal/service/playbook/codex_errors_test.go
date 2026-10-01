package playbook

import (
	"errors"
	"strings"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

func TestCodexFailureTextFindsProviderError(t *testing.T) {
	out := `{"type":"thread.started","thread_id":"x"}
{"type":"error","message":"Your workspace is out of credits. Add credits to continue."}
{"type":"turn.failed","error":{"message":"Your workspace is out of credits. Add credits to continue."}}`
	text := codexFailureText(out, "")
	if codexslots.ClassifyProviderError(text) != codexslots.ReasonCredits {
		t.Fatalf("text = %q", text)
	}
	if got := codexFailureText(`{"type":"item.completed","item":{"text":"port 402 is fine"}}`, ""); codexslots.ClassifyProviderError(got) != "" {
		t.Fatalf("agent output misread as provider error: %q", got)
	}
	var pe *codexProviderError
	if err := error(&codexProviderError{message: "out of credits"}); !errors.As(err, &pe) || !strings.Contains(err.Error(), "out of credits") {
		t.Fatalf("err = %v", err)
	}
}
