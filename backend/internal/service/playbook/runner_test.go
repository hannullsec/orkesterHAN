package playbook

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// Y1: edits the user makes in the target directory while a run is going are
// neither committed by the run nor discarded by its rollbacks.
func TestRunLeavesConcurrentUserEditsAlone(t *testing.T) {
	dir := gitRepo(t, map[string]string{
		"playbook.md": "- [ ] T001: bir\n  kabul: cat t001.txt\n- [ ] T002: bozuk\n  kabul: exit 1\n",
		"notlar.md":   "eski\n",
	})
	w := &fakeWorker{perRound: map[string]func(RoundRequest) error{
		"T001": func(req RoundRequest) error {
			// The user keeps working in their checkout meanwhile.
			if err := os.WriteFile(filepath.Join(dir, "notlar.md"), []byte("kullanıcının yarım işi\n"), 0o644); err != nil {
				return err
			}
			if err := os.WriteFile(filepath.Join(dir, "taslak.txt"), []byte("kaydedilmemiş"), 0o644); err != nil {
				return err
			}
			return os.WriteFile(filepath.Join(req.Dir, "t001.txt"), []byte("T001"), 0o644)
		},
		"T002": func(req RoundRequest) error {
			return os.WriteFile(filepath.Join(req.Dir, "yarim.txt"), []byte(req.Task.ID+string(rune('0'+req.Round))), 0o644)
		},
	}}
	_, r := runToEnd(t, w, dir, Options{})
	if r.Status != RunStopped {
		t.Fatalf("status = %s %q", r.Status, r.StopReason)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "notlar.md")); string(b) != "kullanıcının yarım işi\n" {
		t.Fatalf("user edit lost: %q", b)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "taslak.txt")); string(b) != "kaydedilmemiş" {
		t.Fatalf("untracked user file lost: %q", b)
	}
	st := gitOut(t, dir, "status", "--porcelain")
	if !strings.Contains(st, "notlar.md") || !strings.Contains(st, "taslak.txt") {
		t.Fatalf("user edits should stay uncommitted, status:\n%s", st)
	}
	files := gitOut(t, dir, "log", "--name-only", "--format=", CheckpointRef(r.ID, 0)+"..HEAD")
	if strings.Contains(files, "notlar.md") || strings.Contains(files, "taslak.txt") {
		t.Fatalf("run committed the user's files:\n%s", files)
	}
	// The run's results still reached the checkout by fast-forward.
	if _, err := os.Stat(filepath.Join(dir, "t001.txt")); err != nil {
		t.Fatal("passed task not fast-forwarded into the checkout")
	}
	if msg := gitOut(t, dir, "log", "-1", "--format=%s"); msg != "playbook: durdu" {
		t.Fatalf("last commit = %q", msg)
	}
	if r.Unsynced != "" {
		t.Fatalf("unsynced = %s", r.Unsynced)
	}
	if wts := gitOut(t, dir, "worktree", "list"); strings.Count(wts, "\n") != 0 {
		t.Fatalf("worktrees left behind:\n%s", wts)
	}
}

// Y1: when the user moves HEAD during the run, the run does not touch the
// checkout at all; its result stays on the checkpoint ref and the digest says how to take it.
func TestRunDoesNotMoveUserCommittedHead(t *testing.T) {
	dir := gitRepo(t, map[string]string{"playbook.md": "- [ ] T001: bir\n  kabul: cat t001.txt\n"})
	var userHead string
	w := &fakeWorker{perRound: map[string]func(RoundRequest) error{
		"T001": func(req RoundRequest) error {
			if err := os.WriteFile(filepath.Join(dir, "kendi.txt"), []byte("x"), 0o644); err != nil {
				return err
			}
			gitOut(t, dir, "add", "kendi.txt")
			gitOut(t, dir, "commit", "-q", "-m", "kullanıcı commit'i")
			userHead = gitOut(t, dir, "rev-parse", "HEAD")
			return os.WriteFile(filepath.Join(req.Dir, "t001.txt"), []byte("T001"), 0o644)
		},
	}}
	_, r := runToEnd(t, w, dir, Options{})
	if r.Status != RunCompleted {
		t.Fatalf("status = %s %q", r.Status, r.StopReason)
	}
	if head := gitOut(t, dir, "rev-parse", "HEAD"); head != userHead {
		t.Fatalf("HEAD moved from the user's commit to %s", head)
	}
	if _, err := os.Stat(filepath.Join(dir, "t001.txt")); !os.IsNotExist(err) {
		t.Fatal("run wrote into a checkout whose HEAD the user moved")
	}
	// O5: the user's commit diverged from the result, so ff-only would fail;
	// the digest must suggest a merge that actually works.
	if r.Unsynced == "" || !r.UnsyncedDiverged || strings.Contains(r.Digest, "--ff-only") || !strings.Contains(r.Digest, "`git merge "+short(r.Unsynced)+"`") {
		t.Fatalf("unsynced=%q diverged=%v digest=%q", r.Unsynced, r.UnsyncedDiverged, r.Digest)
	}
	if got := gitOut(t, dir, "show", r.Unsynced+":t001.txt"); got != "T001" {
		t.Fatalf("result commit lacks the task: %q", got)
	}
	gitOut(t, dir, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "--no-edit", "-q", r.Unsynced)
	if _, err := os.Stat(filepath.Join(dir, "t001.txt")); err != nil {
		t.Fatalf("suggested merge did not bring the result: %v", err)
	}
}

// O1: parallel tasks each pass alone but break each other; the combined gate
// catches it and the second one is not integrated.
func TestParallelTasksAreGatedCombined(t *testing.T) {
	noA := "test ! -e a.txt && cat b.txt"
	if runtime.GOOS == "windows" {
		noA = "if (Test-Path a.txt) { exit 1 }; cat b.txt"
	}
	pb := "- [ ] T001: [P] a\n  kabul: cat a.txt\n- [ ] T002: [P] b, a ile çelişir\n  kabul: " + noA + "\n"
	dir := gitRepo(t, map[string]string{"playbook.md": pb})
	w := &fakeWorker{waitFor: 2, perRound: map[string]func(RoundRequest) error{
		"T001": func(req RoundRequest) error { return os.WriteFile(filepath.Join(req.Dir, "a.txt"), []byte("a"), 0o644) },
		"T002": func(req RoundRequest) error { return os.WriteFile(filepath.Join(req.Dir, "b.txt"), []byte("b"), 0o644) },
	}}
	_, r := runToEnd(t, w, dir, Options{})
	if w.peak != 2 {
		t.Fatalf("tasks did not overlap (peak %d)", w.peak)
	}
	if r.Status != RunStopped || !strings.Contains(r.StopReason, "birleşik") {
		t.Fatalf("status = %s %q", r.Status, r.StopReason)
	}
	_, errA := os.Stat(filepath.Join(dir, "a.txt"))
	_, errB := os.Stat(filepath.Join(dir, "b.txt"))
	if errA == nil && errB == nil {
		t.Fatal("both conflicting tasks were integrated")
	}
	passed := 0
	for _, ts := range r.Tasks {
		if ts.Status == StatusPassed {
			passed++
		}
	}
	if passed != 1 {
		t.Fatalf("passed = %d, want 1: %+v", passed, r.Tasks)
	}
	if st := gitOut(t, dir, "status", "--porcelain"); st != "" {
		t.Fatalf("dirty after run: %s", st)
	}
	ledger, _ := os.ReadFile(filepath.Join(dir, "defter.md"))
	if !strings.Contains(string(ledger), "birleşik kabul kırmızı") {
		t.Fatalf("ledger:\n%s", ledger)
	}
}
