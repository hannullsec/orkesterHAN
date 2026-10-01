package store_test

import (
	"context"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
)

func TestSessionCodexSlotRoundTrip(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	seedProject(t, s, "slt")
	rec := sampleRecord("slt")
	rec.Harness = domain.HarnessCodex
	created, err := s.CreateSession(ctx, rec)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}

	if _, _, ok, err := s.GetSessionCodexSlot(ctx, created.ID); err != nil || ok {
		t.Fatalf("empty lookup = ok %v err %v, want none", ok, err)
	}
	if err := s.SetSessionCodexSlot(ctx, created.ID, "2", `C:\Users\me\.codex-2`); err != nil {
		t.Fatalf("set slot: %v", err)
	}
	if err := s.SetSessionCodexSlot(ctx, created.ID, "3", `C:\Users\me\.codex-3`); err != nil {
		t.Fatalf("replace slot: %v", err)
	}
	slot, home, ok, err := s.GetSessionCodexSlot(ctx, created.ID)
	if err != nil || !ok || slot != "3" || home != `C:\Users\me\.codex-3` {
		t.Fatalf("lookup = %q %q %v %v, want slot 3", slot, home, ok, err)
	}

}
