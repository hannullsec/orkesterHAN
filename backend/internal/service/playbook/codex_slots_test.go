package playbook

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

type sequenceSlots struct {
	answers []error
	calls   int
}

func (s *sequenceSlots) Resolve(context.Context, string) (codexslots.Slot, error) {
	i := s.calls
	s.calls++
	if i < len(s.answers) && s.answers[i] != nil {
		return codexslots.Slot{}, s.answers[i]
	}
	return codexslots.Slot{ID: "2", Home: "/h/.codex-2"}, nil
}

func TestCodexWorkerWaitsForSlotResetThenUsesPickedHome(t *testing.T) {
	slots := &sequenceSlots{answers: []error{&codexslots.ExhaustedError{RetryAt: time.Now().Add(-time.Minute)}}}
	home, err := codexHomePicker(slots, "auto")(context.Background())
	if err != nil || home != "/h/.codex-2" || slots.calls != 2 {
		t.Fatalf("home %q err %v calls %d; want slot 2 after one full read", home, err, slots.calls)
	}
}

func TestDefaultWorkerUsesSlotsOnlyWithoutExplicitHome(t *testing.T) {
	s := New(Deps{DataDir: t.TempDir(), CodexSlots: &sequenceSlots{}})
	if w := s.newWorker(Options{Engine: "codex"}, t.TempDir()).(ExecWorker); w.PickCodexHome == nil {
		t.Fatal("codex worker without codexHome did not get a slot picker")
	}
	if w := s.newWorker(Options{Engine: "codex", CodexHome: "/fixed"}, t.TempDir()).(ExecWorker); w.PickCodexHome != nil {
		t.Fatal("explicit codexHome must win over slot selection")
	}
}

func TestCodexWindowsSandboxArgs(t *testing.T) {
	none := func(string) string { return "" }
	slot := func(t *testing.T, config string) string {
		dir := t.TempDir()
		if config != "" {
			if err := os.WriteFile(filepath.Join(dir, "config.toml"), []byte(config), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		return dir
	}
	want := func(t *testing.T, got []string, mode string) {
		t.Helper()
		if len(got) != 2 || got[0] != "-c" || got[1] != `windows.sandbox="`+mode+`"` {
			t.Fatalf("got %v, want %s", got, mode)
		}
	}
	if got := codexWindowsSandboxArgs("linux", "", none); got != nil {
		t.Fatalf("linux = %v, want none", got)
	}
	// The slot's own [windows] sandbox is passed through.
	want(t, codexWindowsSandboxArgs("windows", slot(t, "model = \"x\"\n[windows]\nsandbox = \"elevated\"\n"), none), "elevated")
	want(t, codexWindowsSandboxArgs("windows", slot(t, "[windows]\nsandbox = \"unelevated\"\n"), none), "unelevated")
	// Missing file, missing key, broken TOML or an unknown value: unelevated.
	want(t, codexWindowsSandboxArgs("windows", slot(t, ""), none), "unelevated")
	want(t, codexWindowsSandboxArgs("windows", slot(t, "[windows]\n"), none), "unelevated")
	want(t, codexWindowsSandboxArgs("windows", slot(t, "[windows\nsandbox="), none), "unelevated")
	want(t, codexWindowsSandboxArgs("windows", slot(t, "[windows]\nsandbox = \"x\\\" && calc\"\n"), none), "unelevated")
	// No slot: CODEX_HOME from the env is read.
	fromEnv := slot(t, "[windows]\nsandbox = \"elevated\"\n")
	want(t, codexWindowsSandboxArgs("windows", "", func(k string) string {
		if k == "CODEX_HOME" {
			return fromEnv
		}
		return ""
	}), "elevated")
	// The env override still wins, and "off" passes nothing.
	elevatedSlot := slot(t, "[windows]\nsandbox = \"elevated\"\n")
	want(t, codexWindowsSandboxArgs("windows", elevatedSlot, func(k string) string {
		if k == EnvCodexWindowsSandbox {
			return "unelevated"
		}
		return ""
	}), "unelevated")
	if got := codexWindowsSandboxArgs("windows", elevatedSlot, func(string) string { return "off" }); got != nil {
		t.Fatalf("off = %v, want none", got)
	}
}
