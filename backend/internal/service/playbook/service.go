package playbook

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
)

// Limits from PLAN §2d: at most 3 parallel workers and 3 rounds per task.
const (
	MaxParallel = 3
	MaxRounds   = 3
)

// RunStatus is the lifecycle of a playbook run.
type RunStatus string

// Run statuses.
const (
	RunRunning     RunStatus = "running"
	RunCompleted   RunStatus = "completed"
	RunStopped     RunStatus = "stopped"     // a task failed its gate or stalled; rolled back
	RunFailed      RunStatus = "failed"      // could not run at all (dirty tree, bad playbook, git error)
	RunInterrupted RunStatus = "interrupted" // daemon stopped mid-run; re-run resumes from the ticks
)

// Options configures one run.
type Options struct {
	Path      string `json:"path"`
	Dir       string `json:"dir"`
	Engine    string `json:"engine"`
	Model     string `json:"model,omitempty"`
	CodexHome string `json:"codexHome,omitempty"`
	// CodexSlot (A6) picks the codex worker's account per round: "" or "auto"
	// is the emptiest slot, "1".."3" pins one. Ignored when CodexHome is set.
	CodexSlot string `json:"codexSlot,omitempty"`
	MaxRounds int    `json:"maxRounds"`
	Parallel  int    `json:"parallel"`
	Full      bool   `json:"full,omitempty"`
}

// TaskState is one row of the run's task table.
type TaskState struct {
	Task
	Status     Status     `json:"status"`
	Round      int        `json:"round"`
	Summary    string     `json:"summary,omitempty"`
	LastError  string     `json:"lastError,omitempty"`
	Checkpoint string     `json:"checkpoint,omitempty"`
	Tokens     int64      `json:"tokens"`
	StartedAt  *time.Time `json:"startedAt,omitempty"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
}

// Run is a playbook run and its task table.
type Run struct {
	ID             string      `json:"id"`
	Options        Options     `json:"options"`
	Status         RunStatus   `json:"status"`
	StopReason     string      `json:"stopReason,omitempty"`
	BaseCheckpoint string      `json:"baseCheckpoint,omitempty"`
	LastCheckpoint string      `json:"lastCheckpoint,omitempty"`
	// Unsynced is the result commit the run could not fast-forward into
	// Options.Dir (the user moved HEAD or has conflicting edits); empty when in sync.
	Unsynced    string `json:"unsynced,omitempty"`
	// UnsyncedDiverged (Orkestra O5) means Options.Dir has commits the result
	// lacks, so `merge --ff-only` cannot work and a real merge is needed.
	UnsyncedDiverged bool `json:"unsyncedDiverged,omitempty"`
	Checkpoints int    `json:"checkpoints"`
	Tokens         int64       `json:"tokens"`
	Digest         string      `json:"digest,omitempty"`
	Log            []string    `json:"log"`
	Tasks          []TaskState `json:"tasks"`
	StartedAt      time.Time   `json:"startedAt"`
	FinishedAt     *time.Time  `json:"finishedAt,omitempty"`
}

// Deps configures a Service.
type Deps struct {
	DataDir string
	// Context bounds background runs; the daemon passes its lifetime context.
	Context context.Context
	// NewWorker builds the worker for a run; tests inject fakes.
	NewWorker func(opts Options, logDir string) Worker
	// AcceptTimeout bounds one acceptance command (default 5 min).
	AcceptTimeout time.Duration
	Now           func() time.Time
	// CodexSlots (A6) chooses a codex worker's CODEX_HOME; nil inherits the daemon env.
	CodexSlots CodexSlotResolver
	// CLIPath is the Orkestra CLI the digest tells the user to rerun (D4);
	// empty uses this daemon's own executable, never the `ao` found on PATH.
	CLIPath string
}

// Service owns playbook runs. State lives in <data>/playbooks/<run>/state.json
// instead of SQLite so the fork adds no migration next to upstream's numbering.
type Service struct {
	root          string
	ctx           context.Context
	newWorker     func(Options, string) Worker
	acceptTimeout time.Duration
	now           func() time.Time
	cli           string

	mu      sync.Mutex
	runs    map[string]*Run
	cancels map[string]context.CancelFunc // live runs (O6)
	causes  map[string]string             // why a run was cancelled
	wg      sync.WaitGroup
}

// New constructs a Service and loads persisted runs; runs left `running` by a
// previous daemon are marked interrupted.
func New(d Deps) *Service {
	if d.Context == nil {
		d.Context = context.Background()
	}
	if d.NewWorker == nil {
		d.NewWorker = func(o Options, logDir string) Worker {
			w := ExecWorker{Engine: o.Engine, Model: o.Model, CodexHome: o.CodexHome, LogDir: logDir, Full: o.Full}
			if d.CodexSlots != nil && o.CodexHome == "" {
				w.PickCodexHome = codexHomePicker(d.CodexSlots, o.CodexSlot)
				if reporter, ok := d.CodexSlots.(interface{ ReportHomeError(string, string) string }); ok {
					w.ReportCodexError = reporter.ReportHomeError
				}
			}
			return w
		}
	}
	if d.AcceptTimeout <= 0 {
		d.AcceptTimeout = 5 * time.Minute
	}
	if d.Now == nil {
		d.Now = time.Now
	}
	if d.CLIPath == "" {
		d.CLIPath, _ = os.Executable()
	}
	s := &Service{root: filepath.Join(d.DataDir, "playbooks"), ctx: d.Context, newWorker: d.NewWorker,
		acceptTimeout: d.AcceptTimeout, now: d.Now, cli: d.CLIPath, runs: map[string]*Run{},
		cancels: map[string]context.CancelFunc{}, causes: map[string]string{}}
	s.load()
	return s
}

func (s *Service) load() {
	entries, _ := os.ReadDir(s.root)
	for _, e := range entries {
		b, err := os.ReadFile(filepath.Join(s.root, e.Name(), "state.json"))
		if err != nil {
			continue
		}
		var r Run
		if json.Unmarshal(b, &r) != nil || r.ID == "" {
			continue
		}
		if r.Status == RunRunning {
			r.Status = RunInterrupted
			r.StopReason = "daemon durdu; aynı playbook yeniden çalıştırılınca işaretli maddeler atlanır"
			for i := range r.Tasks {
				if r.Tasks[i].Status == StatusRunning {
					r.Tasks[i].Status = StatusPending
				}
			}
			s.persist(&r)
		}
		s.cleanupWorktrees(&r)
		s.runs[r.ID] = &r
	}
}

// cleanupWorktrees removes worktrees a killed daemon left behind (O5) and
// prunes their registrations so the target repo's `git worktree` stays clean.
func (s *Service) cleanupWorktrees(r *Run) {
	wt := filepath.Join(s.runDir(r.ID), "wt")
	if _, err := os.Stat(wt); err != nil {
		return
	}
	_ = os.RemoveAll(wt)
	if r.Options.Dir == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	_, _ = git(ctx, r.Options.Dir, "worktree", "prune")
}

// Wait blocks until background runs finish (tests).
func (s *Service) Wait() { s.wg.Wait() }

// StopAll cancels every live run and waits up to timeout for them to roll
// back and commit their ledger (O5). It reports whether all runs finished.
func (s *Service) StopAll(timeout time.Duration) bool {
	s.mu.Lock()
	for id, cancel := range s.cancels {
		if s.causes[id] == "" {
			s.causes[id] = "daemon durdu"
		}
		cancel()
	}
	s.mu.Unlock()
	done := make(chan struct{})
	go func() { s.wg.Wait(); close(done) }()
	select {
	case <-done:
		return true
	case <-time.After(timeout):
		return false
	}
}

// Cancel stops a running run (O6). The run rolls back its in-flight tasks,
// commits the ledger and ends `interrupted`; ticked tasks stay done.
func (s *Service) Cancel(_ context.Context, id string) (Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.runs[id]
	if !ok {
		return Run{}, apierr.NotFound("PLAYBOOK_RUN_NOT_FOUND", "Unknown playbook run")
	}
	cancel, live := s.cancels[id]
	if !live || r.Status != RunRunning {
		return Run{}, apierr.Conflict("PLAYBOOK_RUN_NOT_RUNNING", "Playbook run is not running", nil)
	}
	if s.causes[id] == "" {
		s.causes[id] = "kullanıcı durdurdu"
	}
	cancel()
	return snapshot(r), nil
}

// stopCause explains why a run's context ended.
func (s *Service) stopCause(id string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.causes[id]; c != "" {
		return c
	}
	return "daemon durdu"
}

// Get returns a snapshot of one run.
func (s *Service) Get(_ context.Context, id string) (Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.runs[id]
	if !ok {
		return Run{}, apierr.NotFound("PLAYBOOK_RUN_NOT_FOUND", "Unknown playbook run")
	}
	return snapshot(r), nil
}

// List returns run snapshots, newest first.
func (s *Service) List(context.Context) ([]Run, error) {
	s.mu.Lock()
	out := make([]Run, 0, len(s.runs))
	for _, r := range s.runs {
		out = append(out, snapshot(r))
	}
	s.mu.Unlock()
	sort.Slice(out, func(i, j int) bool { return out[i].StartedAt.After(out[j].StartedAt) })
	return out, nil
}

// NextFor parses a playbook file and returns what would be dispatched next.
func (s *Service) NextFor(_ context.Context, path string) ([]Task, []Task, error) {
	tasks, err := readPlaybook(path)
	if err != nil {
		return nil, nil, err
	}
	status := initialStatus(tasks)
	return Dispatch(tasks, status, 0, MaxParallel), Next(tasks, status), nil
}

func snapshot(r *Run) Run {
	c := *r
	c.Tasks = append([]TaskState(nil), r.Tasks...)
	c.Log = append([]string(nil), r.Log...)
	return c
}

func readPlaybook(path string) ([]Task, error) {
	if strings.TrimSpace(path) == "" || !filepath.IsAbs(path) {
		return nil, apierr.Invalid("PLAYBOOK_PATH_INVALID", "Playbook path must be absolute", nil)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, apierr.Invalid("PLAYBOOK_UNREADABLE", "Playbook file cannot be read: "+err.Error(), nil)
	}
	tasks, err := Parse(string(b))
	if err != nil {
		return nil, apierr.Invalid("PLAYBOOK_INVALID", err.Error(), nil)
	}
	if len(tasks) == 0 {
		return nil, apierr.Invalid("PLAYBOOK_EMPTY", "Playbook has no checklist items", nil)
	}
	for _, t := range tasks {
		if !t.Done && !t.HITL && strings.TrimSpace(t.Accept) == "" {
			return nil, apierr.Invalid("PLAYBOOK_ACCEPT_MISSING", t.ID+" has no 'kabul:' line; no done without evidence", nil)
		}
	}
	return tasks, nil
}

func initialStatus(tasks []Task) map[string]Status {
	st := map[string]Status{}
	for _, t := range tasks {
		switch {
		case t.Done:
			st[t.ID] = StatusDone
		case t.HITL:
			st[t.ID] = StatusSkipped
		default:
			st[t.ID] = StatusPending
		}
	}
	return st
}

// Start validates the playbook and launches the run in the background.
func (s *Service) Start(_ context.Context, o Options) (Run, error) {
	tasks, err := readPlaybook(o.Path)
	if err != nil {
		return Run{}, err
	}
	if o.Dir == "" {
		o.Dir = filepath.Dir(o.Path)
	}
	if !filepath.IsAbs(o.Dir) {
		return Run{}, apierr.Invalid("PLAYBOOK_DIR_INVALID", "Working directory must be absolute", nil)
	}
	o.Dir = filepath.Clean(o.Dir)
	switch o.Engine {
	case "":
		o.Engine = "claude"
	case "claude", "codex":
	default:
		return Run{}, apierr.Invalid("PLAYBOOK_ENGINE_INVALID", "Engine must be claude or codex", nil)
	}
	if o.MaxRounds <= 0 || o.MaxRounds > MaxRounds {
		o.MaxRounds = MaxRounds
	}
	if o.Parallel <= 0 || o.Parallel > MaxParallel {
		o.Parallel = MaxParallel
	}
	st := initialStatus(tasks)
	r := &Run{ID: "pb_" + strings.ReplaceAll(uuid.NewString()[:13], "-", ""), Options: o, Status: RunRunning, StartedAt: s.now().UTC(), Log: []string{}}
	for _, t := range tasks {
		r.Tasks = append(r.Tasks, TaskState{Task: t, Status: st[t.ID]})
	}
	s.mu.Lock()
	for _, other := range s.runs {
		if other.Status == RunRunning && strings.EqualFold(other.Options.Dir, o.Dir) {
			s.mu.Unlock()
			return Run{}, apierr.Conflict("PLAYBOOK_DIR_BUSY", "Another playbook run is active in this directory: "+other.ID, nil)
		}
	}
	ctx, cancel := context.WithCancel(s.ctx)
	s.runs[r.ID] = r
	s.cancels[r.ID] = cancel
	s.persistLocked(r)
	snap := snapshot(r)
	s.wg.Add(1)
	s.mu.Unlock()

	go func() {
		defer s.wg.Done()
		defer func() {
			s.mu.Lock()
			delete(s.cancels, r.ID)
			delete(s.causes, r.ID)
			s.mu.Unlock()
			cancel()
		}()
		(&runner{s: s, run: r}).execute(ctx)
	}()
	return snap, nil
}

func (s *Service) runDir(id string) string { return filepath.Join(s.root, id) }

func (s *Service) persist(r *Run) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.persistLocked(r)
}

func (s *Service) persistLocked(r *Run) {
	dir := s.runDir(r.ID)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	b, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return
	}
	tmp := filepath.Join(dir, "state.json.tmp")
	if os.WriteFile(tmp, b, 0o644) == nil {
		_ = os.Rename(tmp, filepath.Join(dir, "state.json"))
	}
}

// update mutates the run under the lock and persists it.
func (s *Service) update(r *Run, fn func(*Run)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fn(r)
	s.persistLocked(r)
}

// Digest renders the zero-token "where did we stop" paragraph (Kilo session
// digest). cli is the Orkestra CLI path for the resume command.
func Digest(r Run, cli string) string {
	var done, open []string
	for _, t := range r.Tasks {
		if t.Status.complete() {
			done = append(done, t.ID)
		} else {
			open = append(open, t.ID)
		}
	}
	name := filepath.Base(r.Options.Path)
	var b strings.Builder
	fmt.Fprintf(&b, "%s: %d maddeden %d tamam", name, len(r.Tasks), len(done))
	if len(done) > 0 {
		fmt.Fprintf(&b, " (%s)", strings.Join(done, ", "))
	}
	switch r.Status {
	case RunCompleted:
		b.WriteString("; playbook bitti")
	case RunStopped, RunFailed, RunInterrupted:
		fmt.Fprintf(&b, "; durdu: %s", r.StopReason)
	}
	if len(open) > 0 {
		fmt.Fprintf(&b, ". Açık: %s", strings.Join(open, ", "))
	}
	if r.LastCheckpoint != "" {
		fmt.Fprintf(&b, ". Son checkpoint %s (%s)", short(r.LastCheckpoint), CheckpointRef(r.ID, r.Checkpoints))
	}
	if r.Unsynced != "" {
		fmt.Fprintf(&b, ". Çalışma dizinine aktarılmadı: %s", syncHint(r.Unsynced, r.UnsyncedDiverged))
	}
	fmt.Fprintf(&b, ". Toplam token %d.", r.Tokens)
	if len(open) > 0 {
		fmt.Fprintf(&b, " Devam: maddeyi/kabulü düzelt, sonra `%s` (işaretli maddeler atlanır).", resumeCommand(cli, r.Options.Path))
	}
	return b.String()
}

// resumeCommand runs this Orkestra's CLI by path (PowerShell call syntax), so
// a PATH that resolves `ao` to an installed upstream AO is never used (D4).
func resumeCommand(cli, playbook string) string {
	if strings.TrimSpace(cli) == "" {
		return fmt.Sprintf("orkestra playbook run \"%s\"", playbook)
	}
	return fmt.Sprintf("& \"%s\" playbook run \"%s\"", cli, playbook)
}

// syncHint is the command that brings the run's result into Options.Dir.
func syncHint(target string, diverged bool) string {
	if diverged {
		return fmt.Sprintf("dizin ayrıştı, ff-only olmaz; `git merge %s`", short(target))
	}
	return fmt.Sprintf("`git merge --ff-only %s`", short(target))
}

func short(sha string) string {
	if len(sha) > 7 {
		return sha[:7]
	}
	return sha
}
