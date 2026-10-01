// Package codexslots is Orkestra's per-worker Codex account module.
//
// A slot is a fixed CODEX_HOME directory the user signed in to once
// (`CODEX_HOME=<slot> codex login`). A slot is chosen only when a session is
// spawned: the registry reads every slot's quota through the Codex app-server
// (account/rateLimits/read) and picks the emptiest one. The choice is stored
// with the session and never changes while it runs; auth.json is never copied.
package codexslots

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// EnvSlots overrides the default slot list: "1=C:/Users/me/.codex,2=D:/codex-b".
const EnvSlots = "ORKESTRA_CODEX_SLOTS"

// Auto asks the registry to pick the emptiest slot.
const Auto = "auto"

// DefaultQuotaTTL bounds how long a quota read is reused between spawns.
const DefaultQuotaTTL = time.Minute

// fallbackRetry is used when every slot is full but none reported a reset time.
const fallbackRetry = 30 * time.Minute

// Pick spreads concurrent spawns: a slot picked within ReservationWindow counts
// PickPenalty percentage points per pick against it, so three workers started
// together land on different slots unless one is far emptier (review O2).
const (
	ReservationWindow = 3 * time.Minute
	PickPenalty       = 15.0
)

// pickReadTimeout bounds the quota reads a spawn waits for; a slot that does
// not answer falls back to its last known value or sorts after known slots (D6).
const pickReadTimeout = 15 * time.Second

// Slot is one Codex credential home.
type Slot struct {
	ID   string `json:"id"`
	Home string `json:"home"`
}

// Quota is the display-safe capacity of one slot.
type Quota struct {
	Slot
	// LoggedIn reports whether the slot has a credential (auth.json).
	LoggedIn bool `json:"loggedIn"`
	// UsedPercent is the highest used share across the provider's windows.
	UsedPercent float64 `json:"usedPercent"`
	// Exhausted means the slot must not receive new work until ResetsAt.
	Exhausted bool       `json:"exhausted"`
	ResetsAt  *time.Time `json:"resetsAt,omitempty"`
	// ExhaustedReason is "credits" or "quota" when the exhaustion was learned
	// from a provider error rather than a quota read (see credits.go).
	ExhaustedReason string `json:"exhaustedReason,omitempty"`
	// Known is false when the quota could not be read; such a slot is only
	// picked after every slot with a known quota.
	Known     bool      `json:"known"`
	Error     string    `json:"error,omitempty"`
	CheckedAt time.Time `json:"checkedAt"`
	// Account, PlanType and the overall bucket's windows are display facts
	// for the A7 panel; they never affect the pick.
	Account   string  `json:"account,omitempty"`
	PlanType  string  `json:"planType,omitempty"`
	Primary   *Window `json:"primary,omitempty"`
	Secondary *Window `json:"secondary,omitempty"`
}

// Window is one provider rate-limit window of the overall bucket.
type Window struct {
	UsedPercent   float64    `json:"usedPercent"`
	WindowMinutes *int64     `json:"windowMinutes,omitempty"`
	ResetsAt      *time.Time `json:"resetsAt,omitempty"`
}

// QuotaReader reads one slot's quota. Implementations must not mutate the
// slot's credential.
type QuotaReader interface {
	ReadQuota(ctx context.Context, slot Slot) (Quota, error)
}

// ExhaustedError reports that no slot can take new work before RetryAt.
type ExhaustedError struct {
	RetryAt time.Time
}

func (e *ExhaustedError) Error() string {
	return fmt.Sprintf("all Codex slots are out of quota until %s", e.RetryAt.Local().Format(time.RFC3339))
}

// ErrUnknownSlot is returned for a slot id that is not configured.
var ErrUnknownSlot = errors.New("unknown Codex slot")

// ErrSlotRequiresCodex is returned when a slot is requested for another harness.
var ErrSlotRequiresCodex = errors.New("codex slot requires the codex harness")

// ErrSlotNotLoggedIn is returned when an explicitly requested slot has no credential.
var ErrSlotNotLoggedIn = errors.New("codex slot is not signed in")

// DefaultSlots returns ~/.codex, ~/.codex-2 and ~/.codex-3 unless EnvSlots
// overrides the list.
func DefaultSlots(homeDir string, getenv func(string) string) []Slot {
	if getenv != nil {
		if raw := strings.TrimSpace(getenv(EnvSlots)); raw != "" {
			if slots := parseSlots(raw); len(slots) > 0 {
				return slots
			}
		}
	}
	return []Slot{
		{ID: "1", Home: filepath.Join(homeDir, ".codex")},
		{ID: "2", Home: filepath.Join(homeDir, ".codex-2")},
		{ID: "3", Home: filepath.Join(homeDir, ".codex-3")},
	}
}

func parseSlots(raw string) []Slot {
	var slots []Slot
	for _, part := range strings.Split(raw, ",") {
		id, home, ok := strings.Cut(strings.TrimSpace(part), "=")
		id, home = strings.TrimSpace(id), strings.TrimSpace(home)
		if !ok || id == "" || id == Auto || home == "" {
			continue
		}
		slots = append(slots, Slot{ID: id, Home: filepath.Clean(home)})
	}
	return slots
}

// HasCredential reports whether a slot home contains a Codex credential.
func HasCredential(home string) bool {
	info, err := os.Stat(filepath.Join(home, "auth.json"))
	return err == nil && !info.IsDir()
}

// Registry owns the slot list, cached quota reads and the pick policy.
type Registry struct {
	slots    []Slot
	reader   QuotaReader
	ttl      time.Duration
	now      func() time.Time
	loggedIn func(string) bool

	mu    sync.Mutex
	cache map[string]Quota
	// inflight de-duplicates concurrent reads of one slot (singleflight).
	inflight map[string]*quotaFlight
	// picks are recent Pick results, the soft reservation behind PickPenalty.
	picks  map[string][]time.Time
	pickMu sync.Mutex
	// marks are provider-learned exhaustions, persisted at statePath.
	marks     map[string]creditMark
	statePath string
}

// NewRegistry builds a registry. A nil reader treats every signed-in slot as
// available with an unknown quota.
func NewRegistry(slots []Slot, reader QuotaReader) *Registry {
	return &Registry{
		slots: append([]Slot(nil), slots...), reader: reader, ttl: DefaultQuotaTTL,
		now: time.Now, loggedIn: HasCredential, cache: make(map[string]Quota),
		inflight: make(map[string]*quotaFlight), picks: make(map[string][]time.Time),
	}
}

// Slots returns the configured slots.
func (r *Registry) Slots() []Slot { return append([]Slot(nil), r.slots...) }

// Find returns the configured slot with the given id.
func (r *Registry) Find(id string) (Slot, bool) {
	for _, slot := range r.slots {
		if slot.ID == id {
			return slot, true
		}
	}
	return Slot{}, false
}

// List reads (or reuses) every slot's quota, all slots in parallel.
func (r *Registry) List(ctx context.Context) []Quota {
	out := make([]Quota, len(r.slots))
	var wg sync.WaitGroup
	for i, slot := range r.slots {
		wg.Add(1)
		go func() {
			defer wg.Done()
			out[i] = r.quota(ctx, slot)
		}()
	}
	wg.Wait()
	return out
}

type quotaFlight struct {
	done chan struct{}
	q    Quota
}

// MarkExhausted records a provider "out of credits"/429 observed outside a
// quota read, so the next pick skips the slot until resetAt.
func (r *Registry) MarkExhausted(slotID string, resetAt *time.Time) {
	slot, ok := r.Find(slotID)
	if !ok {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.cache[slot.ID] = Quota{Slot: slot, LoggedIn: true, Known: true, Exhausted: true, UsedPercent: 100, ResetsAt: resetAt, CheckedAt: r.now()}
}

func (r *Registry) quota(ctx context.Context, slot Slot) Quota {
	return r.applyMark(r.readQuota(ctx, slot), r.now())
}

func (r *Registry) readQuota(ctx context.Context, slot Slot) Quota {
	now := r.now()
	r.mu.Lock()
	cached, ok := r.cache[slot.ID]
	if ok && cached.Exhausted && cached.ResetsAt != nil && now.Before(*cached.ResetsAt) {
		r.mu.Unlock()
		return cached
	}
	if ok && now.Sub(cached.CheckedAt) < r.ttl && !(cached.Exhausted && cached.ResetsAt != nil) {
		r.mu.Unlock()
		return cached
	}
	if f, busy := r.inflight[slot.ID]; busy {
		r.mu.Unlock()
		select {
		case <-f.done:
			return f.q
		case <-ctx.Done():
			return r.staleOr(slot, cached, ok, now, ctx.Err())
		}
	}
	f := &quotaFlight{done: make(chan struct{})}
	r.inflight[slot.ID] = f
	r.mu.Unlock()
	f.q = r.freshQuota(ctx, slot, cached, ok, now)
	r.mu.Lock()
	delete(r.inflight, slot.ID)
	r.mu.Unlock()
	close(f.done)
	return f.q
}

// staleOr returns the last good read (flagged with err) or an unknown quota.
func (r *Registry) staleOr(slot Slot, cached Quota, ok bool, now time.Time, err error) Quota {
	if ok && cached.Known && !cached.Exhausted {
		cached.Error = "stale: " + err.Error()
		return cached
	}
	return Quota{Slot: slot, LoggedIn: r.loggedIn(slot.Home), CheckedAt: now, Error: err.Error()}
}

func (r *Registry) freshQuota(ctx context.Context, slot Slot, cached Quota, cachedOK bool, now time.Time) Quota {
	q := Quota{Slot: slot, CheckedAt: now}
	if !r.loggedIn(slot.Home) {
		q.Error = "not signed in"
	} else if r.reader == nil {
		q.LoggedIn = true
	} else {
		read, err := r.reader.ReadQuota(ctx, slot)
		read.Slot, read.CheckedAt = slot, now
		read.LoggedIn = true
		if err != nil {
			read.Error = err.Error()
			if IsQuotaError(err) {
				read.Known, read.Exhausted, read.UsedPercent = true, true, 100
				read.ExhaustedReason = ClassifyProviderError(err.Error())
			} else if cachedOK && cached.Known && !cached.Exhausted {
				// A slot that stopped answering keeps its last known value (D6).
				read = r.staleOr(slot, cached, true, now, err)
			}
		}
		q = read
	}
	r.mu.Lock()
	r.cache[slot.ID] = q
	r.mu.Unlock()
	if q.ExhaustedReason == ReasonCredits {
		// Remember it across restarts and re-probe only after CreditRetry.
		r.ReportProviderError(slot.ID, q.Error, nil)
	}
	return q
}

// Resolve returns the slot for a spawn: "" or "auto" picks the emptiest slot,
// anything else must name a configured, signed-in slot.
func (r *Registry) Resolve(ctx context.Context, requested string) (Slot, error) {
	requested = strings.TrimSpace(requested)
	if requested == "" || requested == Auto {
		return r.Pick(ctx)
	}
	slot, ok := r.Find(requested)
	if !ok {
		return Slot{}, fmt.Errorf("%w %q", ErrUnknownSlot, requested)
	}
	if !r.loggedIn(slot.Home) {
		return Slot{}, fmt.Errorf("%w: slot %s (%s)", ErrSlotNotLoggedIn, slot.ID, slot.Home)
	}
	return slot, nil
}

// Pick returns the signed-in, non-exhausted slot with the lowest usage. Slots
// whose quota is unknown come after every known slot. When nothing is usable
// it returns *ExhaustedError carrying the earliest reset time.
func (r *Registry) Pick(ctx context.Context) (Slot, error) {
	readCtx, cancel := context.WithTimeout(ctx, pickReadTimeout)
	quotas := r.List(readCtx)
	cancel()
	r.pickMu.Lock()
	defer r.pickMu.Unlock()
	now := r.now()
	candidates := make([]Quota, 0, len(quotas))
	var retry *time.Time
	anySignedIn := false
	for _, q := range quotas {
		if !q.LoggedIn {
			continue
		}
		anySignedIn = true
		if q.Exhausted {
			if q.ResetsAt != nil && (retry == nil || q.ResetsAt.Before(*retry)) {
				retry = q.ResetsAt
			}
			continue
		}
		candidates = append(candidates, q)
	}
	if !anySignedIn {
		return Slot{}, fmt.Errorf("%w: no Codex slot has a credential", ErrSlotNotLoggedIn)
	}
	if len(candidates) == 0 {
		at := r.now().Add(fallbackRetry)
		if retry != nil && retry.After(r.now()) {
			at = *retry
		}
		return Slot{}, &ExhaustedError{RetryAt: at}
	}
	load := func(q Quota) float64 { return q.UsedPercent + PickPenalty*float64(r.recentPicksLocked(q.ID, now)) }
	sort.SliceStable(candidates, func(i, j int) bool {
		if candidates[i].Known != candidates[j].Known {
			return candidates[i].Known
		}
		return load(candidates[i]) < load(candidates[j])
	})
	chosen := candidates[0].Slot
	r.picks[chosen.ID] = append(r.picks[chosen.ID], now)
	return chosen, nil
}

// recentPicksLocked prunes and counts picks of a slot inside ReservationWindow.
func (r *Registry) recentPicksLocked(id string, now time.Time) int {
	kept := r.picks[id][:0]
	for _, at := range r.picks[id] {
		if now.Sub(at) < ReservationWindow {
			kept = append(kept, at)
		}
	}
	r.picks[id] = kept
	return len(kept)
}

// IsQuotaError reports provider errors that mean "this account is out of
// quota" rather than a transient failure.
func IsQuotaError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	for _, needle := range []string{"out of credits", "usage limit", "rate limit reached", "429", "too many requests", "insufficient_quota"} {
		if strings.Contains(msg, needle) {
			return true
		}
	}
	return ClassifyProviderError(msg) != ""
}
