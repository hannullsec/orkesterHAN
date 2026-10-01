package sessionmanager

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// slotStore adds Orkestra's codex-slot persistence to the fake store.
type slotStore struct {
	*fakeStore
	mu    sync.Mutex
	slots map[domain.SessionID][2]string
}

func (s *slotStore) SetSessionCodexSlot(_ context.Context, id domain.SessionID, slotID, home string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.slots[id] = [2]string{slotID, home}
	return nil
}

func (s *slotStore) GetSessionCodexSlot(_ context.Context, id domain.SessionID) (string, string, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.slots[id]
	return v[0], v[1], ok, nil
}

type quotaTable map[string]codexslots.Quota

func (q quotaTable) ReadQuota(_ context.Context, slot codexslots.Slot) (codexslots.Quota, error) {
	return q[slot.ID], nil
}

func signedInSlots(t *testing.T) []codexslots.Slot {
	t.Helper()
	root := t.TempDir()
	var slots []codexslots.Slot
	for _, id := range []string{"1", "2", "3"} {
		home := filepath.Join(root, "codex-"+id)
		if err := os.MkdirAll(home, 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(home, "auth.json"), []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
		slots = append(slots, codexslots.Slot{ID: id, Home: home})
	}
	return slots
}

func newSlotManager(st *slotStore, rt *fakeRuntime, reader codexslots.QuotaReader, slots []codexslots.Slot) *Manager {
	lookPath := func(string) (string, error) { return "/bin/true", nil }
	m := New(Deps{Runtime: rt, Agents: fakeAgents{}, Workspace: &fakeWorkspace{}, Store: st, Messenger: &fakeMessenger{}, Lifecycle: &fakeLCM{store: st.fakeStore}, LookPath: lookPath})
	m.SetCodexSlots(codexslots.NewRegistry(slots, reader))
	return m
}

func newSlotStore() *slotStore {
	st := newFakeStore()
	st.projects["mer"] = domain.ProjectRecord{ID: "mer", Config: domain.ProjectConfig{
		Worker: domain.RoleOverride{Harness: domain.HarnessCodex},
	}}
	return &slotStore{fakeStore: st, slots: map[domain.SessionID][2]string{}}
}

func TestSpawnPicksEmptiestCodexSlotAndSkipsFullOne(t *testing.T) {
	slots := signedInSlots(t)
	reset := time.Now().Add(2 * time.Hour)
	st, rt := newSlotStore(), &fakeRuntime{}
	m := newSlotManager(st, rt, quotaTable{
		"1": {Known: true, UsedPercent: 60},
		"2": {Known: true, UsedPercent: 1, Exhausted: true, ResetsAt: &reset}, // emptiest meter but out of quota
		"3": {Known: true, UsedPercent: 20},
	}, slots)

	rec, _, _, err := m.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Kind: domain.KindWorker, CodexSlot: codexslots.Auto})
	if err != nil {
		t.Fatal(err)
	}
	if got := rt.lastCfg.Env[EnvCodexHome]; got != slots[2].Home {
		t.Fatalf("CODEX_HOME = %q, want slot 3 %q", got, slots[2].Home)
	}
	if got := st.slots[rec.ID]; got[0] != "3" || got[1] != slots[2].Home {
		t.Fatalf("persisted slot = %v, want slot 3", got)
	}
}

func TestRestoreKeepsSpawnedCodexSlot(t *testing.T) {
	slots := signedInSlots(t)
	st, rt := newSlotStore(), &fakeRuntime{}
	m := newSlotManager(st, rt, quotaTable{
		"1": {Known: true, UsedPercent: 90},
		"2": {Known: true, UsedPercent: 10},
		"3": {Known: true, UsedPercent: 50},
	}, slots)
	rec, _, _, err := m.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Kind: domain.KindWorker})
	if err != nil {
		t.Fatal(err)
	}
	if got := rt.lastCfg.Env[EnvCodexHome]; got != slots[1].Home {
		t.Fatalf("spawn CODEX_HOME = %q, want slot 2", got)
	}

	// The daemon restarts and slot 2 is now the fullest; restore must still
	// reuse slot 2 because the session's Codex history lives there.
	stored := st.sessions[rec.ID]
	stored.IsTerminated = true
	stored.Activity = domain.Activity{State: domain.ActivityExited}
	stored.Metadata.AgentSessionID = "codex-thread"
	st.sessions[rec.ID] = stored
	rt2 := &fakeRuntime{}
	m2 := newSlotManager(st, rt2, quotaTable{
		"1": {Known: true, UsedPercent: 0},
		"2": {Known: true, Exhausted: true},
		"3": {Known: true, UsedPercent: 0},
	}, slots)
	if _, err := m2.RestoreWithMode(ctx, rec.ID); err != nil {
		t.Fatal(err)
	}
	if got := rt2.lastCfg.Env[EnvCodexHome]; got != slots[1].Home {
		t.Fatalf("restore CODEX_HOME = %q, want original slot 2 %q", got, slots[1].Home)
	}
}

func TestSpawnAllCodexSlotsFullFailsBeforeCreatingSession(t *testing.T) {
	slots := signedInSlots(t)
	reset := time.Now().Add(time.Hour)
	st, rt := newSlotStore(), &fakeRuntime{}
	full := codexslots.Quota{Known: true, Exhausted: true, ResetsAt: &reset}
	m := newSlotManager(st, rt, quotaTable{"1": full, "2": full, "3": full}, slots)

	_, _, _, err := m.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Kind: domain.KindWorker})
	var exhausted *codexslots.ExhaustedError
	if !errors.As(err, &exhausted) || !exhausted.RetryAt.Equal(reset) {
		t.Fatalf("err = %v, want ExhaustedError until %v", err, reset)
	}
	if len(st.sessions) != 0 || rt.created != 0 {
		t.Fatalf("full spawn left %d sessions / %d runtimes", len(st.sessions), rt.created)
	}
}

func TestSpawnCodexSlotRespectsProjectCodexHomeUnlessExplicit(t *testing.T) {
	slots := signedInSlots(t)
	st, rt := newSlotStore(), &fakeRuntime{}
	project := st.projects["mer"]
	project.Config.Env = map[string]string{"CODEX_HOME": "/pinned/by/project"}
	st.projects["mer"] = project
	m := newSlotManager(st, rt, quotaTable{"1": {Known: true}, "2": {Known: true}, "3": {Known: true}}, slots)

	if _, _, _, err := m.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Kind: domain.KindWorker}); err != nil {
		t.Fatal(err)
	}
	if got := rt.lastCfg.Env[EnvCodexHome]; got != "/pinned/by/project" {
		t.Fatalf("CODEX_HOME = %q, want project pin", got)
	}
	if _, _, _, err := m.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Kind: domain.KindWorker, CodexSlot: "3"}); err != nil {
		t.Fatal(err)
	}
	if got := rt.lastCfg.Env[EnvCodexHome]; got != slots[2].Home {
		t.Fatalf("explicit slot CODEX_HOME = %q, want slot 3", got)
	}
}

func TestSpawnCodexSlotRejectsOtherHarness(t *testing.T) {
	st, rt := newSlotStore(), &fakeRuntime{}
	m := newSlotManager(st, rt, quotaTable{}, signedInSlots(t))
	_, _, _, err := m.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Kind: domain.KindWorker, Harness: domain.HarnessClaudeCode, CodexSlot: "2"})
	if err == nil {
		t.Fatal("claude-code spawn accepted a codex slot")
	}
}
