package playbook

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// runner executes one Run. Task goroutines work in their own detached
// worktrees; the execute goroutine integrates them in the run's integration
// worktree. The user's directory (Options.Dir) is only ever fast-forwarded
// (Y1): nothing there is staged, committed or reset by the run.
type runner struct {
	s      *Service
	run    *Run
	worker Worker
	logDir string
	// repoMu serializes worktree bookkeeping and integration in the target repo;
	// concurrent `git worktree add` calls race on the repository's lock files.
	repoMu   sync.Mutex
	ledgerMu sync.Mutex
	ledger   []string // defter lines waiting for the next commit

	integ      string // integration worktree root: cherry-picks, ticks, ledger commits, resets
	integDir   string // Options.Dir's counterpart inside integ (defter.md lives here)
	playbook   string // file to tick: inside integ when tracked, else Options.Path
	synced     string // Options.Dir HEAD as the run last left it
	syncWarned bool
	integrated []integratedTask // passed tasks in integration order, for the combined gate (O1)
}

type integratedTask struct{ id, accept string }

type taskOutcome struct {
	id     string
	commit string // worktree commit to integrate; empty when the task did not pass
	status Status
	reason string
	seen   int // len(integrated) when the task was dispatched
}

func (r *runner) logf(format string, a ...any) {
	line := fmt.Sprintf(format, a...)
	r.s.update(r.run, func(run *Run) { run.Log = append(run.Log, line) })
}

func (r *runner) note(line string) {
	r.ledgerMu.Lock()
	defer r.ledgerMu.Unlock()
	r.ledger = append(r.ledger, fmt.Sprintf("- %s %s", r.s.now().Format("2006-01-02 15:04"), line))
}

func (r *runner) task(id string, fn func(*TaskState)) {
	r.s.update(r.run, func(run *Run) {
		for i := range run.Tasks {
			if run.Tasks[i].ID == id {
				fn(&run.Tasks[i])
				return
			}
		}
	})
}

func (r *runner) statusMap() map[string]Status {
	r.s.mu.Lock()
	defer r.s.mu.Unlock()
	m := map[string]Status{}
	for _, t := range r.run.Tasks {
		m[t.ID] = t.Status
	}
	return m
}

func (r *runner) tasks() []Task {
	r.s.mu.Lock()
	defer r.s.mu.Unlock()
	out := make([]Task, len(r.run.Tasks))
	for i, t := range r.run.Tasks {
		out[i] = t.Task
	}
	return out
}

func (r *runner) execute(ctx context.Context) {
	o := r.run.Options
	r.logDir = filepath.Join(r.s.runDir(r.run.ID), "logs")
	if err := os.MkdirAll(r.logDir, 0o755); err != nil {
		r.finish(RunFailed, err.Error())
		return
	}
	r.worker = r.s.newWorker(o, r.logDir)

	if out, err := git(ctx, o.Dir, "rev-parse", "--is-inside-work-tree"); err != nil || out != "true" {
		r.finish(RunFailed, o.Dir+" bir git deposu değil")
		return
	}
	if dirty, err := git(ctx, o.Dir, "status", "--porcelain"); err != nil || dirty != "" {
		r.finish(RunFailed, "çalışma ağacı temiz değil; önce commit edin")
		return
	}
	base, err := git(ctx, o.Dir, "rev-parse", "HEAD")
	if err != nil {
		r.finish(RunFailed, err.Error())
		return
	}
	if _, err := git(ctx, o.Dir, "update-ref", CheckpointRef(r.run.ID, 0), base); err != nil {
		r.finish(RunFailed, err.Error())
		return
	}
	r.s.update(r.run, func(run *Run) { run.BaseCheckpoint, run.LastCheckpoint = base, base })
	r.synced = base
	if err := r.openIntegration(ctx, base); err != nil {
		r.finish(RunFailed, "entegrasyon worktree'si açılamadı: "+err.Error())
		return
	}

	pending := 0
	for _, t := range r.run.Tasks {
		switch t.Status {
		case StatusPending:
			pending++
		case StatusSkipped:
			r.note(t.ID + ": atlandı (HITL)")
		}
	}
	r.note(fmt.Sprintf("BAŞLA %s motor=%s bekleyen=%d run=%s", filepath.Base(o.Path), o.Engine, pending, r.run.ID))
	r.logf("%s: %d madde, %d bekleyen, motor=%s, paralel=%d", o.Path, len(r.run.Tasks), pending, o.Engine, o.Parallel)

	results := make(chan taskOutcome)
	running := 0
	stopReason := ""
	for {
		if stopReason == "" && ctx.Err() == nil {
			for _, t := range Dispatch(r.tasks(), r.statusMap(), running, o.Parallel) {
				now := r.s.now().UTC()
				r.task(t.ID, func(ts *TaskState) { ts.Status, ts.StartedAt = StatusRunning, &now })
				running++
				checkpoint, seen := r.run.LastCheckpoint, len(r.integrated)
				go func(t Task) {
					out := r.runTask(ctx, t, checkpoint)
					out.seen = seen
					results <- out
				}(t)
			}
		}
		if running == 0 {
			break
		}
		res := <-results
		running--
		if res.commit != "" {
			if err := r.integrate(ctx, res); err != nil {
				res.status, res.reason = StatusFailed, "birleştirme: "+err.Error()
			} else {
				continue
			}
		}
		now := r.s.now().UTC()
		r.task(res.id, func(ts *TaskState) { ts.Status, ts.FinishedAt = res.status, &now })
		if stopReason == "" {
			stopReason = res.id + ": " + res.reason
		}
	}

	switch {
	case ctx.Err() != nil:
		r.finish(RunInterrupted, r.s.stopCause(r.run.ID))
	case stopReason != "":
		r.finish(RunStopped, stopReason)
	default:
		r.finish(RunCompleted, "")
	}
}

// openIntegration checks out the base into the run's own worktree. Everything
// that commits or resets happens there, so edits the user makes in Options.Dir
// while the run is going are never swept into a playbook commit or discarded.
func (r *runner) openIntegration(ctx context.Context, base string) error {
	o := r.run.Options
	wt := filepath.Join(r.s.runDir(r.run.ID), "wt", "_entegre")
	_ = os.RemoveAll(wt)
	prefix, err := git(ctx, o.Dir, "rev-parse", "--show-prefix")
	if err != nil {
		return err
	}
	r.repoMu.Lock()
	_, _ = git(ctx, o.Dir, "worktree", "prune")
	_, err = git(ctx, o.Dir, "worktree", "add", "--detach", wt, base)
	r.repoMu.Unlock()
	if err != nil {
		return err
	}
	r.integ, r.integDir, r.playbook = wt, filepath.Join(wt, filepath.FromSlash(prefix)), o.Path
	// A tracked playbook is ticked inside the integration worktree and reaches
	// the user with the fast-forward; one outside the repo is ticked in place.
	// Paths are resolved by git itself (Windows 8.3 names, case, symlinks).
	pdir := filepath.Dir(o.Path)
	top, err1 := git(ctx, o.Dir, "rev-parse", "--show-toplevel")
	ptop, err2 := git(ctx, pdir, "rev-parse", "--show-toplevel")
	if err1 == nil && err2 == nil && top == ptop {
		if rel, err := git(ctx, pdir, "ls-files", "--full-name", "--error-unmatch", "--", filepath.Base(o.Path)); err == nil && rel != "" {
			r.playbook = filepath.Join(wt, filepath.FromSlash(rel))
		}
	}
	return nil
}

// runTask gives one task its own worktree at the checkpoint and loops worker
// round → gate until the gate passes, rounds run out, or the error repeats.
func (r *runner) runTask(ctx context.Context, t Task, checkpoint string) taskOutcome {
	o := r.run.Options
	wt := filepath.Join(r.s.runDir(r.run.ID), "wt", t.ID)
	_ = os.RemoveAll(wt)
	r.repoMu.Lock()
	_, _ = git(ctx, o.Dir, "worktree", "prune")
	_, err := git(ctx, o.Dir, "worktree", "add", "--detach", wt, checkpoint)
	r.repoMu.Unlock()
	if err != nil {
		return taskOutcome{id: t.ID, status: StatusFailed, reason: err.Error()}
	}
	var stall StallDetector
	fix, ref := "", ""
	for round := 1; round <= o.MaxRounds; round++ {
		if ctx.Err() != nil {
			r.rollback(wt, checkpoint)
			return taskOutcome{id: t.ID, status: StatusPending, reason: r.s.stopCause(r.run.ID)}
		}
		r.task(t.ID, func(ts *TaskState) { ts.Round = round })
		prefix := filepath.Join(r.logDir, fmt.Sprintf("%s-t%d", t.ID, round))
		res, err := r.worker.Round(ctx, RoundRequest{Task: t, Round: round, MaxRounds: o.MaxRounds, Dir: wt, FixError: fix, WorkerRef: ref, LogPrefix: prefix})
		if err != nil {
			r.logf("%s tur %d/%d işçi hatası: %s", t.ID, round, o.MaxRounds, Tail(err.Error(), 3))
			r.rollback(wt, checkpoint)
			r.task(t.ID, func(ts *TaskState) { ts.LastError = err.Error() })
			if ctx.Err() != nil {
				return taskOutcome{id: t.ID, status: StatusPending, reason: r.s.stopCause(r.run.ID)}
			}
			return taskOutcome{id: t.ID, status: StatusFailed, reason: "işçi hatası, " + short(checkpoint) + " checkpoint'ine dönüldü"}
		}
		gate := RunAccept(ctx, wt, t.Accept, r.s.acceptTimeout)
		_ = os.WriteFile(prefix+".kabul.txt", []byte(gate.Output), 0o644)
		verdict := "KIRMIZI"
		if gate.Passed {
			verdict = "YEŞİL"
		}
		r.s.update(r.run, func(run *Run) { run.Tokens += res.Tokens })
		r.task(t.ID, func(ts *TaskState) {
			ts.Summary, ts.Tokens = res.Summary, ts.Tokens+res.Tokens
			if !gate.Passed {
				ts.LastError = Tail(gate.Output, 10)
			}
		})
		r.logf("%s tur %d/%d kabul=%s token=%d | %s", t.ID, round, o.MaxRounds, verdict, res.Tokens, res.Summary)
		// A worker that says it could not do the task is not done, even when a
		// weak acceptance command happens to pass.
		if gate.Passed && workerGaveUp(res.Summary) {
			r.rollback(wt, checkpoint)
			reason := fmt.Sprintf("işçi '%s' dedi (kabul yeşil olsa da), %s checkpoint'ine dönüldü", workerVerdict(res.Summary), short(checkpoint))
			r.note(fmt.Sprintf("%s: DURDU — %s. Özet: %s", t.ID, reason, res.Summary))
			r.task(t.ID, func(ts *TaskState) { ts.LastError = res.Summary })
			return taskOutcome{id: t.ID, status: StatusFailed, reason: reason}
		}
		if gate.Passed {
			commit, err := r.commitWorktree(ctx, wt, t.ID)
			if err != nil {
				r.rollback(wt, checkpoint)
				return taskOutcome{id: t.ID, status: StatusFailed, reason: err.Error()}
			}
			r.note(fmt.Sprintf("%s: complete (tur %d)", t.ID, round))
			return taskOutcome{id: t.ID, commit: commit, status: StatusPassed}
		}
		if stall.Repeated(gate.Output) {
			r.rollback(wt, checkpoint)
			reason := fmt.Sprintf("takıldı — aynı hata tur %d'de tekrarlandı, %s checkpoint'ine dönüldü", round, short(checkpoint))
			r.note(fmt.Sprintf("%s: DURDU — %s. Son hata: %s", t.ID, reason, oneLine(Tail(gate.Output, 3))))
			return taskOutcome{id: t.ID, status: StatusStalled, reason: reason}
		}
		fix, ref = Tail(gate.Output, 40), res.WorkerRef
	}
	r.rollback(wt, checkpoint)
	reason := fmt.Sprintf("%d turda kabul geçmedi, %s checkpoint'ine dönüldü", o.MaxRounds, short(checkpoint))
	r.note(fmt.Sprintf("%s: DURDU — %s. Son hata: %s", t.ID, reason, oneLine(Tail(fix, 3))))
	return taskOutcome{id: t.ID, status: StatusFailed, reason: reason}
}

// workerVerdict is the `durum` of a Summarize line ("yapamadim: …" → "yapamadim").
func workerVerdict(summary string) string {
	verdict, _, _ := strings.Cut(summary, ":")
	return strings.TrimSpace(verdict)
}

var gaveUpFold = strings.NewReplacer("ı", "i", "İ", "i", "ş", "s", "Ş", "s")

// workerGaveUp reports a worker summary whose durum is yapamadim/basarisiz.
func workerGaveUp(summary string) bool {
	switch strings.ToLower(gaveUpFold.Replace(workerVerdict(summary))) {
	case "yapamadim", "basarisiz":
		return true
	}
	return false
}

func oneLine(s string) string { return strings.ReplaceAll(s, "\n", " / ") }

// commitWorktree records the task's changes as a detached commit to cherry-pick.
func (r *runner) commitWorktree(ctx context.Context, wt, id string) (string, error) {
	if _, err := git(ctx, wt, "add", "-A"); err != nil {
		return "", err
	}
	if _, err := git(ctx, wt, "-c", "user.name=Orkestra", "-c", "user.email=orkestra@localhost", "-c", "commit.gpgsign=false",
		"commit", "-q", "--allow-empty", "--no-verify", "-m", "playbook: "+id); err != nil {
		return "", err
	}
	return git(ctx, wt, "rev-parse", "HEAD")
}

// rollback resets a failed task's worktree to its checkpoint and removes it;
// the target directory never saw the task's changes.
func (r *runner) rollback(wt, checkpoint string) {
	ctx := context.Background()
	_, _ = git(ctx, wt, "reset", "-q", "--hard", checkpoint)
	_, _ = git(ctx, wt, "clean", "-fdq")
	r.removeWorktree(wt)
}

func (r *runner) removeWorktree(wt string) {
	r.repoMu.Lock()
	defer r.repoMu.Unlock()
	ctx := context.Background()
	if _, err := git(ctx, r.run.Options.Dir, "worktree", "remove", wt); err != nil {
		_, _ = git(ctx, r.run.Options.Dir, "worktree", "remove", "--force", wt)
	}
}

// resetIntegration drops a half-applied task from the integration worktree.
// This is the only reset --hard outside task worktrees, and it is our own tree.
func (r *runner) resetIntegration() {
	ctx := context.Background()
	_, _ = git(ctx, r.integ, "cherry-pick", "--abort")
	_, _ = git(ctx, r.integ, "reset", "-q", "--hard", r.run.LastCheckpoint)
	_, _ = git(ctx, r.integ, "clean", "-fdq")
}

// integrate applies a passed task in the integration worktree as one commit,
// re-gates it combined with tasks it was not tested against, ticks the
// playbook, writes the ledger, advances the checkpoint ref and fast-forwards
// the user's directory.
func (r *runner) integrate(ctx context.Context, res taskOutcome) error {
	o := r.run.Options
	wt := filepath.Join(r.s.runDir(r.run.ID), "wt", res.id)
	defer r.removeWorktree(wt)
	r.repoMu.Lock()
	defer r.repoMu.Unlock()
	if _, err := git(ctx, r.integ, "cherry-pick", "--no-commit", res.commit); err != nil {
		r.resetIntegration()
		r.note(fmt.Sprintf("%s: DURDU — birleştirme çakışması, %s checkpoint'ine dönüldü", res.id, short(r.run.LastCheckpoint)))
		return err
	}
	var line int
	var accept string
	for _, t := range r.tasks() {
		if t.ID == res.id {
			line, accept = t.Line, t.Accept
		}
	}
	// O1: a task that ran in parallel was gated against its dispatch
	// checkpoint only. When others were integrated meanwhile, re-run its gate
	// and theirs on the combined tree before it counts as done.
	if since := r.integrated[min(res.seen, len(r.integrated)):]; len(since) > 0 {
		checks := append([]integratedTask{{id: res.id, accept: accept}}, since...)
		for _, c := range checks {
			gate := RunAccept(ctx, r.integ, c.accept, r.s.acceptTimeout)
			if !gate.Passed {
				r.resetIntegration()
				r.note(fmt.Sprintf("%s: DURDU — birleşik kabul kırmızı (%s), %s checkpoint'ine dönüldü. Son hata: %s",
					res.id, c.id, short(r.run.LastCheckpoint), oneLine(Tail(gate.Output, 3))))
				r.task(res.id, func(ts *TaskState) { ts.LastError = Tail(gate.Output, 10) })
				return fmt.Errorf("birleşik hâlde %s kabulü kırmızı", c.id)
			}
		}
		r.logf("%s birleşik kabul YEŞİL (%d komut)", res.id, len(checks))
	}
	if b, err := os.ReadFile(r.playbook); err != nil {
		r.logf("%s: playbook okunamadı, işaretlenmedi: %s", res.id, err)
	} else if err := os.WriteFile(r.playbook, []byte(TickLine(string(b), line)), 0o644); err != nil {
		r.logf("%s: playbook işaretlenemedi: %s", res.id, err)
	}
	sha, err := r.commit(ctx, "playbook: "+res.id+" tamam")
	if err != nil {
		r.resetIntegration()
		return err
	}
	now := r.s.now().UTC()
	r.s.update(r.run, func(run *Run) {
		run.Checkpoints++
		run.LastCheckpoint = sha
		for i := range run.Tasks {
			if run.Tasks[i].ID == res.id {
				run.Tasks[i].Status, run.Tasks[i].Checkpoint, run.Tasks[i].FinishedAt = StatusPassed, sha, &now
			}
		}
	})
	r.integrated = append(r.integrated, integratedTask{id: res.id, accept: accept})
	if _, err := git(ctx, o.Dir, "update-ref", CheckpointRef(r.run.ID, r.run.Checkpoints), sha); err != nil {
		return err
	}
	r.sync(ctx, sha)
	return nil
}

// commit flushes ledger lines into defter.md and commits the integration worktree.
func (r *runner) commit(ctx context.Context, msg string) (string, error) {
	r.ledgerMu.Lock()
	lines := r.ledger
	r.ledger = nil
	r.ledgerMu.Unlock()
	if len(lines) > 0 {
		path := filepath.Join(r.integDir, "defter.md")
		head := ""
		if _, err := os.Stat(path); err != nil {
			head = "# Defter\n\n"
		}
		f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
		if err != nil {
			return "", err
		}
		_, err = f.WriteString(head + strings.Join(lines, "\n") + "\n")
		_ = f.Close()
		if err != nil {
			return "", err
		}
	}
	if _, err := git(ctx, r.integ, "add", "-A"); err != nil {
		return "", err
	}
	if _, err := git(ctx, r.integ, "commit", "-q", "--allow-empty", "--no-verify", "-m", msg); err != nil {
		return "", err
	}
	return git(ctx, r.integ, "rev-parse", "HEAD")
}

// sync fast-forwards Options.Dir to target. It only moves a HEAD the run left
// there itself, and `merge --ff-only` refuses rather than overwrite local
// edits, so the user's work is never staged, committed or discarded. When it
// cannot, the result stays on the checkpoint ref and Run.Unsynced says so.
func (r *runner) sync(ctx context.Context, target string) {
	dir := r.run.Options.Dir
	head, err := git(ctx, dir, "rev-parse", "HEAD")
	switch {
	case err != nil:
	case head == target:
		r.synced = target
		return
	case head != r.synced:
		err = fmt.Errorf("HEAD koşu dışında %s'e ilerledi", short(head))
	default:
		if _, err = git(ctx, dir, "merge", "--ff-only", "-q", target); err == nil {
			r.synced = target
			r.s.update(r.run, func(run *Run) { run.Unsynced = "" })
			return
		}
	}
	// O5: ff-only only works while the user's HEAD is an ancestor of target.
	_, ancestorErr := git(ctx, dir, "merge-base", "--is-ancestor", "HEAD", target)
	diverged := ancestorErr != nil
	r.s.update(r.run, func(run *Run) { run.Unsynced, run.UnsyncedDiverged = target, diverged })
	if !r.syncWarned {
		r.syncWarned = true
		r.logf("çalışma dizinine aktarılmadı (%s); sonuç checkpoint'te, almak için: %s", Tail(err.Error(), 1), syncHint(target, diverged))
	}
}

func (r *runner) finish(status RunStatus, reason string) {
	now := r.s.now().UTC()
	r.s.update(r.run, func(run *Run) {
		run.Status, run.StopReason, run.FinishedAt = status, reason, &now
	})
	digest := Digest(r.s.snapshotOf(r.run), r.s.cli)
	if r.integ != "" {
		verdict := "BİTTİ"
		if status != RunCompleted {
			verdict = "DURDU"
		}
		r.note(fmt.Sprintf("%s toplam token=%d", verdict, r.run.Tokens))
		r.note("NEREDE KALDIK: " + digest)
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		if sha, err := r.commit(ctx, "playbook: "+strings.ToLower(verdict)); err != nil {
			r.logf("defter commit edilemedi: %s", err)
		} else {
			r.sync(ctx, sha)
		}
		cancel()
		r.removeWorktree(r.integ)
		digest = Digest(r.s.snapshotOf(r.run), r.s.cli)
	}
	_ = os.WriteFile(filepath.Join(r.s.runDir(r.run.ID), "digest.md"), []byte(digest+"\n"), 0o644)
	r.s.update(r.run, func(run *Run) { run.Digest = digest })
	if reason != "" {
		r.logf("%s: %s", strings.ToUpper(string(status)), reason)
	}
	r.logf("NEREDE KALDIK: %s", digest)
}

func (s *Service) snapshotOf(r *Run) Run {
	s.mu.Lock()
	defer s.mu.Unlock()
	return snapshot(r)
}
