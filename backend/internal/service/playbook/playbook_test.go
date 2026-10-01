package playbook

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestParseImplicitDepsParallelHITLAndFields(t *testing.T) {
	tasks, err := Parse(strings.Join([]string{
		"# başlık",
		"- [x] T001: ilk",
		"  kabul: `exit 0`",
		"- [ ] T002: [P] a",
		"  kabul: exit 0",
		"  dosyalar: a.txt",
		"  ek hedef satırı",
		"- [ ] T003: [P] b",
		"  kabul: exit 0",
		"  oncelik: yuksek",
		"- [ ] T004: son",
		"  kabul: exit 0",
		"- [ ] T005: insan <!-- HITL: onay -->",
		"- [ ] T006: açık bağımlılık",
		"  bagimli: T001, T003",
		"  kabul: exit 0",
	}, "\n"))
	if err != nil {
		t.Fatal(err)
	}
	if len(tasks) != 6 {
		t.Fatalf("tasks = %d", len(tasks))
	}
	byID := map[string]Task{}
	for _, tk := range tasks {
		byID[tk.ID] = tk
	}
	if !byID["T001"].Done || byID["T001"].Accept != "exit 0" {
		t.Fatalf("T001 = %+v", byID["T001"])
	}
	if got := strings.Join(byID["T003"].Deps, ","); got != "" {
		t.Fatalf("[P] T003 deps = %q, want none ([P] without bagimli is parallel-safe)", got)
	}
	if got := strings.Join(byID["T004"].Deps, ","); got != "T001,T002,T003" {
		t.Fatalf("T004 deps = %q", got)
	}
	if !byID["T005"].HITL || byID["T003"].Priority != PriorityHigh || byID["T002"].Files != "a.txt" {
		t.Fatalf("fields not parsed: %+v %+v %+v", byID["T005"], byID["T003"], byID["T002"])
	}
	if !strings.Contains(byID["T002"].Goal, "ek hedef satırı") {
		t.Fatalf("goal continuation lost: %q", byID["T002"].Goal)
	}
	if got := strings.Join(byID["T006"].Deps, ","); got != "T001,T003" {
		t.Fatalf("explicit deps = %q", got)
	}
	if _, err := Parse("- [ ] T001: a\n  bagimli: T009\n"); err == nil {
		t.Fatal("unknown dependency accepted")
	}
}

func TestNextIsDeterministicAndDispatchCapsParallel(t *testing.T) {
	var lines []string
	for i := 1; i <= 5; i++ {
		lines = append(lines, fmt.Sprintf("- [ ] T%03d: [P] iş %d\n  kabul: exit 0", i, i))
	}
	lines = append(lines, "- [ ] T006: sıralı\n  kabul: exit 0")
	tasks, err := Parse(strings.Join(lines, "\n"))
	if err != nil {
		t.Fatal(err)
	}
	status := initialStatus(tasks)
	status["T004"] = StatusDone
	tasks[4].Priority = PriorityHigh // T005 first
	ids := func(ts []Task) string {
		var out []string
		for _, t := range ts {
			out = append(out, t.ID)
		}
		return strings.Join(out, ",")
	}
	if got := ids(Next(tasks, status)); got != "T005,T001,T002,T003" {
		t.Fatalf("next = %s", got)
	}
	if got := ids(Dispatch(tasks, status, 0, 3)); got != "T005,T001,T002" {
		t.Fatalf("dispatch = %s", got)
	}
	if got := ids(Dispatch(tasks, status, 2, 3)); got != "T005" {
		t.Fatalf("dispatch with 2 running = %s", got)
	}
	for _, id := range []string{"T001", "T002", "T003", "T005"} {
		status[id] = StatusPassed
	}
	if got := ids(Dispatch(tasks, status, 0, 3)); got != "T006" {
		t.Fatalf("sequential task dispatch = %s", got)
	}
}

func TestRunAcceptFalseLastLineFails(t *testing.T) {
	dir := t.TempDir()
	if g := RunAccept(context.Background(), dir, "echo False", time.Minute); g.Passed {
		t.Fatalf("False last line passed: %q", g.Output)
	}
	if g := RunAccept(context.Background(), dir, "echo ok", time.Minute); !g.Passed {
		t.Fatalf("ok failed: %q", g.Output)
	}
	if g := RunAccept(context.Background(), dir, "exit 3", time.Minute); g.Passed || !strings.Contains(g.Output, "exit code 3") {
		t.Fatalf("exit 3: %+v", g)
	}
}

func TestStallDetector(t *testing.T) {
	var d StallDetector
	if d.Repeated("exit code 1\nx") || d.Repeated("exit code 1\ny") {
		t.Fatal("different errors flagged")
	}
	if !d.Repeated("exit  code 1\n y") {
		t.Fatal("same error (whitespace aside) not flagged")
	}
}

// fakeWorker writes files per task; "broken" tasks never satisfy the gate.
type fakeWorker struct {
	mu       sync.Mutex
	calls    []RoundRequest
	active   int32
	peak     int32
	waitFor  int32 // hold each round until this many workers overlapped (or 10s)
	onRound  func(RoundRequest)
	perRound map[string]func(RoundRequest) error
}

func (f *fakeWorker) Round(_ context.Context, req RoundRequest) (RoundResult, error) {
	n := atomic.AddInt32(&f.active, 1)
	defer atomic.AddInt32(&f.active, -1)
	for {
		p := atomic.LoadInt32(&f.peak)
		if n <= p || atomic.CompareAndSwapInt32(&f.peak, p, n) {
			break
		}
	}
	f.mu.Lock()
	f.calls = append(f.calls, req)
	fn := f.perRound[req.Task.ID]
	f.mu.Unlock()
	for deadline := time.Now().Add(10 * time.Second); atomic.LoadInt32(&f.peak) < f.waitFor && time.Now().Before(deadline); {
		time.Sleep(20 * time.Millisecond)
	}
	if fn != nil {
		if err := fn(req); err != nil {
			return RoundResult{}, err
		}
	} else if err := os.WriteFile(filepath.Join(req.Dir, strings.ToLower(req.Task.ID)+".txt"), []byte(req.Task.ID), 0o644); err != nil {
		return RoundResult{}, err
	}
	return RoundResult{Summary: "bitti: " + req.Task.ID, Tokens: 10, WorkerRef: "sess-" + req.Task.ID}, nil
}

func gitRepo(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	run := func(args ...string) {
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
	}
	run("init", "-q")
	run("config", "user.name", "test")
	run("config", "user.email", "test@example.com")
	run("config", "commit.gpgsign", "false")
	for name, body := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	run("add", "-A")
	run("commit", "-q", "-m", "start")
	return dir
}

func runToEnd(t *testing.T, w Worker, dir string, o Options) (*Service, Run) {
	t.Helper()
	s := New(Deps{DataDir: t.TempDir(), NewWorker: func(Options, string) Worker { return w }, AcceptTimeout: time.Minute})
	if o.Path == "" {
		o.Path = filepath.Join(dir, "playbook.md")
	}
	started, err := s.Start(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	s.Wait()
	r, err := s.Get(context.Background(), started.ID)
	if err != nil {
		t.Fatal(err)
	}
	return s, r
}

const fivePlaybook = `# örnek
- [ ] T001: bir
  kabul: cat t001.txt
- [ ] T002: iki
  kabul: cat t002.txt
- [ ] T003: üç
  kabul: cat t003.txt
- [ ] T004: dört
  kabul: cat t004.txt
- [ ] T005: bozuk
  kabul: cat sayac.txt; exit 1
`

func gitOut(t *testing.T, dir string, args ...string) string {
	t.Helper()
	out, err := git(context.Background(), dir, args...)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestRunPassesFourAndRollsBackBrokenAfterThreeRounds(t *testing.T) {
	dir := gitRepo(t, map[string]string{"playbook.md": fivePlaybook})
	w := &fakeWorker{perRound: map[string]func(RoundRequest) error{
		"T005": func(req RoundRequest) error {
			// Different output each round, so only the round limit stops it.
			_ = os.WriteFile(filepath.Join(req.Dir, "sayac.txt"), []byte(fmt.Sprint("tur ", req.Round)), 0o644)
			return os.WriteFile(filepath.Join(req.Dir, "yarim.txt"), []byte("yarım iş"), 0o644)
		},
	}}
	_, r := runToEnd(t, w, dir, Options{})

	if r.Status != RunStopped || !strings.Contains(r.StopReason, "3 turda kabul geçmedi") {
		t.Fatalf("status = %s reason = %q", r.Status, r.StopReason)
	}
	for _, ts := range r.Tasks {
		want := StatusPassed
		if ts.ID == "T005" {
			want = StatusFailed
		}
		if ts.Status != want {
			t.Fatalf("%s status = %s, want %s", ts.ID, ts.Status, want)
		}
	}
	if r.Tasks[4].Round != 3 {
		t.Fatalf("T005 rounds = %d", r.Tasks[4].Round)
	}
	// Fix rounds go back to the same worker with the gate error.
	var t5 []RoundRequest
	for _, c := range w.calls {
		if c.Task.ID == "T005" {
			t5 = append(t5, c)
		}
	}
	if len(t5) != 3 || t5[0].FixError != "" || !strings.Contains(t5[1].FixError, "tur 1") || t5[2].WorkerRef != "sess-T005" {
		t.Fatalf("T005 rounds = %+v", t5)
	}
	// Rolled back: nothing of T005 in the target, tree clean, checkpoints 0..4.
	if _, err := os.Stat(filepath.Join(dir, "yarim.txt")); !os.IsNotExist(err) {
		t.Fatal("broken task's file leaked into the target directory")
	}
	if st := gitOut(t, dir, "status", "--porcelain"); st != "" {
		t.Fatalf("dirty after run: %s", st)
	}
	for n := 0; n <= 4; n++ {
		gitOut(t, dir, "rev-parse", "--verify", CheckpointRef(r.ID, n))
	}
	if gitOut(t, dir, "rev-parse", CheckpointRef(r.ID, 4)) != gitOut(t, dir, "rev-parse", "HEAD~1") {
		t.Fatal("last checkpoint is not the commit before the ledger commit")
	}
	if msg := gitOut(t, dir, "log", "-1", "--format=%s"); msg != "playbook: durdu" {
		t.Fatalf("last commit = %q", msg)
	}
	pb, _ := os.ReadFile(filepath.Join(dir, "playbook.md"))
	if strings.Count(string(pb), "- [x]") != 4 || !strings.Contains(string(pb), "- [ ] T005") {
		t.Fatalf("ticks wrong:\n%s", pb)
	}
	ledger, _ := os.ReadFile(filepath.Join(dir, "defter.md"))
	for _, want := range []string{"T001: complete (tur 1)", "T005: DURDU", "NEREDE KALDIK"} {
		if !strings.Contains(string(ledger), want) {
			t.Fatalf("ledger missing %q:\n%s", want, ledger)
		}
	}
	if !strings.Contains(r.Digest, "5 maddeden 4 tamam") || !strings.Contains(r.Digest, "Açık: T005") {
		t.Fatalf("digest = %q", r.Digest)
	}
	if r.Tokens != 70 {
		t.Fatalf("tokens = %d", r.Tokens)
	}

	// Re-running resumes: ticked items are skipped, only T005 is attempted.
	w2 := &fakeWorker{perRound: map[string]func(RoundRequest) error{"T005": func(req RoundRequest) error {
		return os.WriteFile(filepath.Join(req.Dir, "sayac.txt"), []byte("x"), 0o644)
	}}}
	_, r2 := runToEnd(t, w2, dir, Options{})
	if len(w2.calls) == 0 || w2.calls[0].Task.ID != "T005" {
		t.Fatalf("resume calls = %+v", w2.calls)
	}
	if r2.Status != RunStopped || !strings.Contains(r2.StopReason, "takıldı") || r2.Tasks[4].Round != 2 {
		t.Fatalf("stall: status=%s reason=%q round=%d", r2.Status, r2.StopReason, r2.Tasks[4].Round)
	}
}

func TestRunParallelBatchUsesAtMostThreeWorkers(t *testing.T) {
	var b strings.Builder
	for i := 1; i <= 5; i++ {
		fmt.Fprintf(&b, "- [ ] T%03d: [P] paralel %d\n  kabul: cat t%03d.txt\n", i, i, i)
	}
	b.WriteString("- [ ] T006: sonra\n  kabul: cat t001.txt\n")
	dir := gitRepo(t, map[string]string{"playbook.md": b.String()})
	w := &fakeWorker{waitFor: 3}
	_, r := runToEnd(t, w, dir, Options{})
	if r.Status != RunCompleted {
		t.Fatalf("status = %s %s", r.Status, r.StopReason)
	}
	if w.peak != 3 {
		t.Fatalf("peak parallel workers = %d, want 3", w.peak)
	}
	last := w.calls[len(w.calls)-1]
	if last.Task.ID != "T006" {
		t.Fatalf("sequential task did not run last: %s", last.Task.ID)
	}
	for i := 1; i <= 5; i++ {
		if _, err := os.Stat(filepath.Join(dir, fmt.Sprintf("t%03d.txt", i))); err != nil {
			t.Fatalf("parallel result t%03d not integrated", i)
		}
	}
	if !strings.Contains(r.Digest, "playbook bitti") {
		t.Fatalf("digest = %q", r.Digest)
	}
}

func TestRunRefusesDirtyTreeAndMissingAccept(t *testing.T) {
	dir := gitRepo(t, map[string]string{"playbook.md": "- [ ] T001: a\n  kabul: exit 0\n"})
	if err := os.WriteFile(filepath.Join(dir, "kirli.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	_, r := runToEnd(t, &fakeWorker{}, dir, Options{})
	if r.Status != RunFailed || !strings.Contains(r.StopReason, "temiz değil") {
		t.Fatalf("dirty: %s %q", r.Status, r.StopReason)
	}
	if _, err := os.Stat(filepath.Join(dir, "defter.md")); !os.IsNotExist(err) {
		t.Fatal("dirty tree was written to")
	}

	dir2 := gitRepo(t, map[string]string{"playbook.md": "- [ ] T001: kanıtsız\n"})
	s := New(Deps{DataDir: t.TempDir()})
	if _, err := s.Start(context.Background(), Options{Path: filepath.Join(dir2, "playbook.md")}); err == nil || !strings.Contains(err.Error(), "kabul") {
		t.Fatalf("missing accept err = %v", err)
	}
}

func TestInterruptedRunIsMarkedOnLoad(t *testing.T) {
	data := t.TempDir()
	s := New(Deps{DataDir: data})
	r := &Run{ID: "pb_x", Status: RunRunning, StartedAt: time.Now(), Tasks: []TaskState{{Task: Task{ID: "T001"}, Status: StatusRunning}}}
	s.persist(r)
	got, err := New(Deps{DataDir: data}).Get(context.Background(), "pb_x")
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != RunInterrupted || got.Tasks[0].Status != StatusPending {
		t.Fatalf("after reload: %s %s", got.Status, got.Tasks[0].Status)
	}
}

// Orkestra O4: the field-test playbook. T004 is [P] without `bagimli:`, so it
// runs in the first [P] batch next to T002 instead of after T003/T005, and
// ready tasks follow priority > fewer deps > file order.
func TestParallelTasksWithoutDepsJoinFirstBatch(t *testing.T) {
	tasks, err := Parse(strings.Join([]string{
		"- [ ] T001: merhaba",
		"  kabul: exit 0",
		"- [ ] T002: [P] sayilar",
		"  kabul: exit 0",
		"- [ ] T003: topla",
		"  kabul: exit 0",
		"  bagimli: T002",
		"- [ ] T004: [P] renkler",
		"  kabul: exit 0",
		"- [ ] T005: notlar",
		"  kabul: exit 0",
		"  bagimli: T001, T003",
	}, "\n"))
	if err != nil {
		t.Fatal(err)
	}
	ids := func(ts []Task) string {
		var out []string
		for _, t := range ts {
			out = append(out, t.ID)
		}
		return strings.Join(out, ",")
	}
	status := initialStatus(tasks)
	var waves []string
	for {
		wave := Dispatch(tasks, status, 0, MaxParallel)
		if len(wave) == 0 {
			break
		}
		waves = append(waves, ids(wave))
		for _, tk := range wave {
			status[tk.ID] = StatusPassed
		}
	}
	if got := strings.Join(waves, " | "); got != "T001 | T002,T004 | T003 | T005" {
		t.Fatalf("waves = %s, want T001 | T002,T004 | T003 | T005", got)
	}
}
