package codexslots

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

// resetMargin waits a little past the provider's reset time before retrying.
const resetMargin = 30 * time.Second

// transientBackoff is the retry ladder for failures that are not quota
// exhaustion (PLAN §2a: 30 s → 1 → 2 → 4 → 8 → 16 → 30 min). Failures past the
// ladder drop the job.
var transientBackoff = []time.Duration{
	30 * time.Second, time.Minute, 2 * time.Minute, 4 * time.Minute,
	8 * time.Minute, 16 * time.Minute, 30 * time.Minute,
}

// SpawnFunc performs one spawn attempt.
type SpawnFunc func(ctx context.Context, cfg ports.SpawnConfig) (sessionID string, err error)

// QueuedSpawn is the display-safe view of a waiting spawn.
type QueuedSpawn struct {
	ID          string    `json:"id"`
	ProjectID   string    `json:"projectId,omitempty"`
	DisplayName string    `json:"displayName,omitempty"`
	RetryAt     time.Time `json:"retryAt"`
	Attempts    int       `json:"attempts"`
	LastError   string    `json:"lastError,omitempty"`
	// Running is true while the queued spawn is being attempted; it cannot be
	// cancelled then (review D2).
	Running bool `json:"running"`
}

// Cancel errors.
var (
	ErrQueuedNotFound = errors.New("queued codex spawn not found")
	ErrQueuedRunning  = errors.New("queued codex spawn is starting and can no longer be cancelled")
)

type queued struct {
	view      QueuedSpawn
	key       string
	cfg       ports.SpawnConfig
	transient int
	timer     stopper
}

type stopper interface{ Stop() bool }

// Queue holds Codex spawns that found every slot full and starts each one at
// the earliest slot reset. It lives in daemon memory: a daemon restart drops
// waiting jobs (documented limitation).
type Queue struct {
	ctx   context.Context
	spawn SpawnFunc
	log   *slog.Logger
	now   func() time.Time
	after func(time.Duration, func()) stopper

	mu    sync.Mutex
	seq   int
	items map[string]*queued
	// OnStarted is called after a queued job spawns a session (tests, events).
	OnStarted func(QueuedSpawn, string)
}

// NewQueue builds a queue whose timers stop with ctx.
func NewQueue(ctx context.Context, spawn SpawnFunc, log *slog.Logger) *Queue {
	if log == nil {
		log = slog.New(slog.DiscardHandler)
	}
	return &Queue{
		ctx: ctx, spawn: spawn, log: log, now: time.Now,
		after: func(d time.Duration, f func()) stopper { return time.AfterFunc(d, f) },
		items: make(map[string]*queued),
	}
}

// Enqueue schedules cfg for retryAt and returns its queue entry. A spawn
// identical to one already waiting (same project, kind, harness, name, issue
// and prompt: a user retrying after "queued") returns the existing entry
// instead of queueing a duplicate session (review Y3).
func (q *Queue) Enqueue(cfg ports.SpawnConfig, retryAt time.Time) QueuedSpawn {
	q.mu.Lock()
	defer q.mu.Unlock()
	key := spawnKey(cfg)
	for _, existing := range q.items {
		if existing.key == key {
			q.log.Info("codex spawn already queued; not queueing a duplicate", "queue_id", existing.view.ID)
			return existing.view
		}
	}
	q.seq++
	item := &queued{cfg: cfg, key: key, view: QueuedSpawn{
		ID:          fmt.Sprintf("codexq-%d-%d", q.now().Unix(), q.seq),
		ProjectID:   string(cfg.ProjectID),
		DisplayName: cfg.DisplayName,
	}}
	q.items[item.view.ID] = item
	q.scheduleLocked(item, retryAt.Add(resetMargin))
	q.log.Info("codex spawn queued until a slot resets", "queue_id", item.view.ID, "retry_at", item.view.RetryAt)
	return item.view
}

// List returns waiting jobs ordered by retry time.
func (q *Queue) List() []QueuedSpawn {
	q.mu.Lock()
	defer q.mu.Unlock()
	out := make([]QueuedSpawn, 0, len(q.items))
	for _, item := range q.items {
		out = append(out, item.view)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].RetryAt.Before(out[j].RetryAt) })
	return out
}

func spawnKey(cfg ports.SpawnConfig) string {
	return strings.Join([]string{string(cfg.ProjectID), string(cfg.Kind), string(cfg.Harness), cfg.DisplayName,
		string(cfg.IssueID), string(cfg.ParentSessionID), cfg.Prompt}, "\x1f")
}

// Cancel removes a waiting job. A job whose spawn is in progress returns
// ErrQueuedRunning: the session is about to open and cancelling would lie.
func (q *Queue) Cancel(id string) error {
	q.mu.Lock()
	defer q.mu.Unlock()
	item, ok := q.items[id]
	if !ok {
		return ErrQueuedNotFound
	}
	if item.view.Running {
		return ErrQueuedRunning
	}
	if item.timer != nil {
		item.timer.Stop()
	}
	delete(q.items, id)
	return nil
}

func (q *Queue) scheduleLocked(item *queued, at time.Time) {
	item.view.RetryAt = at
	delay := at.Sub(q.now())
	if delay < 0 {
		delay = 0
	}
	id := item.view.ID
	item.timer = q.after(delay, func() { q.run(id) })
}

func (q *Queue) run(id string) {
	if q.ctx.Err() != nil {
		return
	}
	q.mu.Lock()
	item, ok := q.items[id]
	if !ok {
		q.mu.Unlock()
		return
	}
	item.view.Attempts++
	item.view.Running = true
	cfg := item.cfg
	q.mu.Unlock()

	sessionID, err := q.spawn(q.ctx, cfg)

	q.mu.Lock()
	defer q.mu.Unlock()
	item.view.Running = false
	if err == nil {
		delete(q.items, id)
		q.log.Info("queued codex spawn started", "queue_id", id, "session", sessionID)
		if q.OnStarted != nil {
			view := item.view
			go q.OnStarted(view, sessionID)
		}
		return
	}
	item.view.LastError = err.Error()
	var exhausted *ExhaustedError
	if errors.As(err, &exhausted) {
		item.transient = 0
		q.scheduleLocked(item, exhausted.RetryAt.Add(resetMargin))
		q.log.Info("codex slots still full; queued spawn rescheduled", "queue_id", id, "retry_at", item.view.RetryAt)
		return
	}
	if errors.Is(err, ErrSlotNotLoggedIn) || errors.Is(err, ErrUnknownSlot) || item.transient >= len(transientBackoff) {
		delete(q.items, id)
		q.log.Warn("queued codex spawn dropped", "queue_id", id, "error", err)
		return
	}
	delay := transientBackoff[item.transient]
	item.transient++
	q.scheduleLocked(item, q.now().Add(delay))
	q.log.Warn("queued codex spawn failed; retrying", "queue_id", id, "retry_at", item.view.RetryAt, "error", err)
}
