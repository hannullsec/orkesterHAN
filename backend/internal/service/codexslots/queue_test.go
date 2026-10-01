package codexslots

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

type fakeTimer struct {
	delay   time.Duration
	fire    func()
	stopped bool
}

func (f *fakeTimer) Stop() bool { f.stopped = true; return true }

type timerLog struct {
	mu     sync.Mutex
	timers []*fakeTimer
}

func (l *timerLog) after(d time.Duration, f func()) stopper {
	l.mu.Lock()
	defer l.mu.Unlock()
	t := &fakeTimer{delay: d, fire: f}
	l.timers = append(l.timers, t)
	return t
}

func (l *timerLog) last() *fakeTimer {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.timers[len(l.timers)-1]
}

func newTestQueue(spawn SpawnFunc) (*Queue, *timerLog, time.Time) {
	now := time.Date(2026, 9, 30, 12, 0, 0, 0, time.UTC)
	q := NewQueue(context.Background(), spawn, nil)
	timers := &timerLog{}
	q.now = func() time.Time { return now }
	q.after = timers.after
	return q, timers, now
}

func TestQueueStartsAtResetAndRequeuesWhileFull(t *testing.T) {
	var calls int
	reset1 := time.Date(2026, 9, 30, 14, 0, 0, 0, time.UTC)
	reset2 := time.Date(2026, 9, 30, 16, 0, 0, 0, time.UTC)
	q, timers, now := newTestQueue(func(_ context.Context, cfg ports.SpawnConfig) (string, error) {
		calls++
		if calls == 1 {
			return "", &ExhaustedError{RetryAt: reset2}
		}
		return "orktest-7", nil
	})
	started := make(chan string, 1)
	q.OnStarted = func(_ QueuedSpawn, id string) { started <- id }

	item := q.Enqueue(ports.SpawnConfig{ProjectID: "orktest", DisplayName: "iş"}, reset1)
	if want := reset1.Add(resetMargin).Sub(now); timers.last().delay != want {
		t.Fatalf("first wait = %v, want until reset (%v)", timers.last().delay, want)
	}
	if got := q.List(); len(got) != 1 || got[0].ID != item.ID {
		t.Fatalf("queue = %+v", got)
	}

	timers.last().fire() // slots still full at the first reset
	if calls != 1 || len(q.List()) != 1 {
		t.Fatalf("calls=%d queue=%d, want requeued", calls, len(q.List()))
	}
	if want := reset2.Add(resetMargin).Sub(now); timers.last().delay != want {
		t.Fatalf("second wait = %v, want %v", timers.last().delay, want)
	}

	timers.last().fire()
	select {
	case id := <-started:
		if id != "orktest-7" {
			t.Fatalf("started %q", id)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("queued spawn never started")
	}
	if len(q.List()) != 0 {
		t.Fatalf("queue not drained: %+v", q.List())
	}
}

func TestQueueBacksOffTransientAndDropsCredentialErrors(t *testing.T) {
	errs := []error{errors.New("HTTP 529 overloaded"), ErrSlotNotLoggedIn}
	q, timers, _ := newTestQueue(func(context.Context, ports.SpawnConfig) (string, error) {
		err := errs[0]
		errs = errs[1:]
		return "", err
	})
	q.Enqueue(ports.SpawnConfig{}, time.Date(2026, 9, 30, 12, 0, 0, 0, time.UTC))
	timers.last().fire()
	if got := timers.last().delay; got != transientBackoff[0] {
		t.Fatalf("transient retry after %v, want %v", got, transientBackoff[0])
	}
	timers.last().fire()
	if len(q.List()) != 0 {
		t.Fatalf("credential failure should drop the job: %+v", q.List())
	}
}

func TestQueueCancel(t *testing.T) {
	q, timers, _ := newTestQueue(func(context.Context, ports.SpawnConfig) (string, error) {
		t.Fatal("cancelled job ran")
		return "", nil
	})
	item := q.Enqueue(ports.SpawnConfig{}, time.Now())
	if err := q.Cancel(item.ID); err != nil || !timers.last().stopped {
		t.Fatal("cancel did not stop the timer")
	}
	timers.last().fire()
}

// D2: a job whose spawn is in progress cannot be cancelled, so the session
// that opens is never an unreported "cancelled" one.
func TestQueueCancelRefusesRunningJob(t *testing.T) {
	var q *Queue
	var cancelErr error
	q, timers, _ := newTestQueue(func(context.Context, ports.SpawnConfig) (string, error) {
		cancelErr = q.Cancel(q.List()[0].ID)
		return "orktest-9", nil
	})
	started := make(chan string, 1)
	q.OnStarted = func(_ QueuedSpawn, id string) { started <- id }
	q.Enqueue(ports.SpawnConfig{ProjectID: "p"}, time.Now())
	timers.last().fire()
	if !errors.Is(cancelErr, ErrQueuedRunning) {
		t.Fatalf("cancel during spawn = %v", cancelErr)
	}
	if id := <-started; id != "orktest-9" {
		t.Fatalf("started %q", id)
	}
	if err := q.Cancel("nope"); !errors.Is(err, ErrQueuedNotFound) {
		t.Fatalf("unknown cancel = %v", err)
	}
}

// Y3: retrying the same spawn while it waits does not queue a second session.
func TestQueueEnqueueDeduplicatesIdenticalSpawn(t *testing.T) {
	q, _, _ := newTestQueue(func(context.Context, ports.SpawnConfig) (string, error) { return "", nil })
	cfg := ports.SpawnConfig{ProjectID: "p", Kind: "orchestrator", DisplayName: "orch"}
	a := q.Enqueue(cfg, time.Now())
	b := q.Enqueue(cfg, time.Now())
	if a.ID != b.ID || len(q.List()) != 1 {
		t.Fatalf("duplicate queued: %s %s %d", a.ID, b.ID, len(q.List()))
	}
	cfg.Prompt = "başka iş"
	if c := q.Enqueue(cfg, time.Now()); c.ID == a.ID || len(q.List()) != 2 {
		t.Fatalf("different spawn deduplicated")
	}
}
