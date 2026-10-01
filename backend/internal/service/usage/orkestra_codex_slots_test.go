package usage

import (
	"context"
	"path/filepath"
	"testing"
)

// Orkestra O3: Codex sessions launched from slot 2/3 homes are discovered and
// accepted, not only those under the primary CODEX_HOME.
func TestDiscoverCodexPathFindsRolloutInSlotHome(t *testing.T) {
	const nativeID = "22222222-2222-4222-8222-222222222222"
	base := t.TempDir()
	primary := filepath.Join(base, ".codex")
	slot2 := filepath.Join(base, ".codex-2")
	path := filepath.Join(slot2, "sessions", "2026", "10", "01", "rollout-"+nativeID+".jsonl")
	writeUsageFixture(t, path, codexSessionMetaFixture(t, nativeID, ""))

	roots := SourceRoots{
		CodexSessions: filepath.Join(primary, "sessions"),
		CodexArchived: filepath.Join(primary, "archived_sessions"),
		CodexSlots:    []CodexRoots{{Sessions: filepath.Join(slot2, "sessions"), Archived: filepath.Join(slot2, "archived_sessions")}},
	}
	collector := NewCollector(collectorTestStore(t), roots, nil)
	got, err := collector.discoverCodexPath(context.Background(), nativeID, "")
	mustNoError(t, err)
	want, _ := filepath.EvalSymlinks(path)
	if got == "" || filepath.Clean(got) != filepath.Clean(want) {
		t.Fatalf("discoverCodexPath = %q, want slot-2 rollout %q", got, want)
	}
	if !collector.withinCodexSessions(context.Background(), got) {
		t.Fatal("slot-2 rollout treated as outside Codex session roots")
	}
}

func TestDefaultSourceRootsIncludesCodexSlots(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("CODEX_HOME", "")
	t.Setenv("ORKESTRA_CODEX_SLOTS", "")

	roots, err := DefaultSourceRoots(context.Background(), filepath.Join(home, "data"))
	mustNoError(t, err)
	if len(roots.CodexSlots) != 2 ||
		roots.CodexSlots[0].Sessions != filepath.Join(home, ".codex-2", "sessions") ||
		roots.CodexSlots[1].Archived != filepath.Join(home, ".codex-3", "archived_sessions") {
		t.Fatalf("CodexSlots = %#v, want .codex-2 and .codex-3", roots.CodexSlots)
	}

	custom := filepath.Join(home, "baska")
	t.Setenv("ORKESTRA_CODEX_SLOTS", "1="+filepath.Join(home, ".codex")+",2="+custom)
	roots, err = DefaultSourceRoots(context.Background(), filepath.Join(home, "data"))
	mustNoError(t, err)
	if len(roots.CodexSlots) != 1 || roots.CodexSlots[0].Sessions != filepath.Join(custom, "sessions") {
		t.Fatalf("CodexSlots with env = %#v, want only %s", roots.CodexSlots, custom)
	}

	t.Setenv("ORKESTRA_CODEX_SLOTS", "off")
	roots, err = DefaultSourceRoots(context.Background(), filepath.Join(home, "data"))
	mustNoError(t, err)
	if len(roots.CodexSlots) != 0 {
		t.Fatalf("CodexSlots with off = %#v, want none", roots.CodexSlots)
	}
}
