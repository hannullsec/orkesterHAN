package session

// Orkestra: API errors for Codex slot selection (PLAN A6).

import (
	"errors"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// CodexSlotsExhaustedCode is returned when every Codex slot is out of quota.
// Details carry "retryAt" (RFC 3339): the earliest slot reset.
const CodexSlotsExhaustedCode = "CODEX_SLOTS_EXHAUSTED"

func codexSlotAPIError(err error) error {
	var exhausted *codexslots.ExhaustedError
	switch {
	case errors.As(err, &exhausted):
		return apierr.New(apierr.KindTooManyRequests, CodexSlotsExhaustedCode, exhausted.Error(),
			map[string]any{"retryAt": exhausted.RetryAt.UTC().Format(time.RFC3339)})
	case errors.Is(err, codexslots.ErrUnknownSlot), errors.Is(err, codexslots.ErrSlotRequiresCodex):
		return apierr.Invalid("CODEX_SLOT_INVALID", err.Error(), nil)
	case errors.Is(err, codexslots.ErrSlotNotLoggedIn):
		return apierr.Conflict("CODEX_SLOT_NOT_SIGNED_IN", err.Error(), nil)
	}
	return nil
}
