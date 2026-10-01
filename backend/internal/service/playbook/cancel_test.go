package playbook

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
)

// blockingWorker holds every round until its context is cancelled.
type blockingWorker struct{ started chan string }

func (b blockingWorker) Round(ctx context.Context, req RoundRequest) (RoundResult, error) {
	_ = os.WriteFile(filepath.Join(req.Dir, "yarim.txt"), []byte("yarım"), 0o644)
	b.started <- req.Task.ID
	<-ctx.Done()
	return RoundResult{}, ctx.Err()
}

func startBlocked(t *testing.T) (*Service, string, string) {
	t.Helper()
	dir := gitRepo(t, map[string]string{"playbook.md": "- [ ] T001: uzun\n  kabul: exit 0\n"})
	w := blockingWorker{started: make(chan string, 1)}
	s := New(Deps{DataDir: t.TempDir(), NewWorker: func(Options, string) Worker { return w }, AcceptTimeout: time.Minute})
	r, err := s.Start(context.Background(), Options{Path: filepath.Join(dir, "playbook.md")})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-w.started:
	case <-time.After(30 * time.Second):
		t.Fatal("worker never started")
	}
	return s, r.ID, dir
}

func assertRolledBack(t *testing.T, s *Service, id, dir, cause string) {
	t.Helper()
	r, err := s.Get(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	if r.Status != RunInterrupted || r.StopReason != cause {
		t.Fatalf("status = %s %q, want interrupted %q", r.Status, r.StopReason, cause)
	}
	if r.Tasks[0].Status != StatusPending {
		t.Fatalf("task status = %s", r.Tasks[0].Status)
	}
	if _, err := os.Stat(filepath.Join(dir, "yarim.txt")); !os.IsNotExist(err) {
		t.Fatal("cancelled task's work leaked into the checkout")
	}
	if st := gitOut(t, dir, "status", "--porcelain"); st != "" {
		t.Fatalf("dirty after cancel: %s", st)
	}
	if wts := gitOut(t, dir, "worktree", "list"); strings.Count(wts, "\n") != 0 {
		t.Fatalf("worktrees left behind:\n%s", wts)
	}
	ledger, _ := os.ReadFile(filepath.Join(dir, "defter.md"))
	if !strings.Contains(string(ledger), "DURDU") {
		t.Fatalf("ledger not committed:\n%s", ledger)
	}
}

// O6: a running playbook can be stopped without stopping the daemon.
func TestCancelStopsRunningPlaybook(t *testing.T) {
	s, id, dir := startBlocked(t)
	if _, err := s.Cancel(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() { s.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Minute):
		t.Fatal("run did not stop after cancel")
	}
	assertRolledBack(t, s, id, dir, "kullanıcı durdurdu")

	var ae *apierr.Error
	if _, err := s.Cancel(context.Background(), id); !errors.As(err, &ae) || ae.Code != "PLAYBOOK_RUN_NOT_RUNNING" {
		t.Fatalf("second cancel err = %v", err)
	}
	if _, err := s.Cancel(context.Background(), "pb_yok"); !errors.As(err, &ae) || ae.Code != "PLAYBOOK_RUN_NOT_FOUND" {
		t.Fatalf("unknown cancel err = %v", err)
	}
}

// O5: daemon shutdown cancels runs and waits for their rollback and ledger commit.
func TestStopAllWaitsForRollback(t *testing.T) {
	s, id, dir := startBlocked(t)
	if !s.StopAll(time.Minute) {
		t.Fatal("StopAll timed out")
	}
	assertRolledBack(t, s, id, dir, "daemon durdu")
	if !s.StopAll(time.Second) {
		t.Fatal("StopAll with no live runs should return at once")
	}
}

// O5: worktrees of a run a killed daemon left `running` are removed and pruned on load.
func TestLoadCleansInterruptedWorktrees(t *testing.T) {
	dir := gitRepo(t, map[string]string{"a.txt": "a"})
	data := t.TempDir()
	s := New(Deps{DataDir: data})
	wt := filepath.Join(s.runDir("pb_eski"), "wt", "T001")
	gitOut(t, dir, "worktree", "add", "--detach", wt, "HEAD")
	s.persist(&Run{ID: "pb_eski", Status: RunRunning, Options: Options{Dir: dir}, StartedAt: time.Now()})

	New(Deps{DataDir: data})
	if _, err := os.Stat(wt); !os.IsNotExist(err) {
		t.Fatal("left-over worktree not removed")
	}
	if wts := gitOut(t, dir, "worktree", "list"); strings.Count(wts, "\n") != 0 {
		t.Fatalf("worktree registration not pruned:\n%s", wts)
	}
}
