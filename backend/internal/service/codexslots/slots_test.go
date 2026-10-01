package codexslots

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

type fakeReader struct {
	mu     sync.Mutex
	quotas map[string]Quota
	errs   map[string]error
	reads  map[string]int
}

func (f *fakeReader) ReadQuota(_ context.Context, slot Slot) (Quota, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.reads == nil {
		f.reads = map[string]int{}
	}
	f.reads[slot.ID]++
	if err := f.errs[slot.ID]; err != nil {
		return Quota{}, err
	}
	return f.quotas[slot.ID], nil
}

var testSlots = []Slot{{ID: "1", Home: "/h/.codex"}, {ID: "2", Home: "/h/.codex-2"}, {ID: "3", Home: "/h/.codex-3"}}

func newTestRegistry(reader QuotaReader, signedIn ...string) (*Registry, *time.Time) {
	now := time.Date(2026, 9, 30, 12, 0, 0, 0, time.UTC)
	r := NewRegistry(testSlots, reader)
	r.now = func() time.Time { return now }
	in := map[string]bool{}
	for _, id := range signedIn {
		in["/h/.codex"+map[string]string{"1": "", "2": "-2", "3": "-3"}[id]] = true
	}
	r.loggedIn = func(home string) bool { return in[home] }
	return r, &now
}

func TestPickSkipsExhaustedAndChoosesEmptiest(t *testing.T) {
	reset := time.Date(2026, 9, 30, 15, 0, 0, 0, time.UTC)
	reader := &fakeReader{quotas: map[string]Quota{
		"1": {Known: true, UsedPercent: 5, Exhausted: true, ResetsAt: &reset},
		"2": {Known: true, UsedPercent: 70},
		"3": {Known: true, UsedPercent: 20},
	}}
	r, _ := newTestRegistry(reader, "1", "2", "3")
	slot, err := r.Pick(context.Background())
	if err != nil || slot.ID != "3" {
		t.Fatalf("Pick = %v, %v; want slot 3 (emptiest non-exhausted)", slot, err)
	}
}

func TestPickTreatsOutOfCreditsErrorAsFull(t *testing.T) {
	reader := &fakeReader{
		quotas: map[string]Quota{"2": {Known: true, UsedPercent: 90}},
		errs:   map[string]error{"1": errors.New("You are out of credits"), "3": errors.New("HTTP 429 Too Many Requests")},
	}
	r, _ := newTestRegistry(reader, "1", "2", "3")
	slot, err := r.Pick(context.Background())
	if err != nil || slot.ID != "2" {
		t.Fatalf("Pick = %v, %v; want slot 2", slot, err)
	}
}

func TestPickPrefersKnownQuotaOverUnknown(t *testing.T) {
	reader := &fakeReader{
		quotas: map[string]Quota{"2": {Known: true, UsedPercent: 80}},
		errs:   map[string]error{"3": errors.New("app-server did not start")},
	}
	r, _ := newTestRegistry(reader, "2", "3")
	slot, err := r.Pick(context.Background())
	if err != nil || slot.ID != "2" {
		t.Fatalf("Pick = %v, %v; want known slot 2 before unknown slot 3", slot, err)
	}
}

func TestPickAllExhaustedReturnsEarliestReset(t *testing.T) {
	early := time.Date(2026, 9, 30, 13, 0, 0, 0, time.UTC)
	late := time.Date(2026, 9, 30, 18, 0, 0, 0, time.UTC)
	reader := &fakeReader{quotas: map[string]Quota{
		"2": {Known: true, Exhausted: true, ResetsAt: &late},
		"3": {Known: true, Exhausted: true, ResetsAt: &early},
	}}
	r, _ := newTestRegistry(reader, "2", "3")
	_, err := r.Pick(context.Background())
	var exhausted *ExhaustedError
	if !errors.As(err, &exhausted) || !exhausted.RetryAt.Equal(early) {
		t.Fatalf("Pick err = %v; want ExhaustedError at %v", err, early)
	}
}

func TestPickIgnoresSlotsWithoutCredential(t *testing.T) {
	reader := &fakeReader{quotas: map[string]Quota{"1": {Known: true}, "2": {Known: true, UsedPercent: 50}}}
	r, _ := newTestRegistry(reader, "2")
	slot, err := r.Pick(context.Background())
	if err != nil || slot.ID != "2" {
		t.Fatalf("Pick = %v, %v; want only signed-in slot 2", slot, err)
	}
	if reader.reads["1"] != 0 {
		t.Fatalf("signed-out slot was read %d times", reader.reads["1"])
	}
	r2, _ := newTestRegistry(reader)
	if _, err := r2.Pick(context.Background()); !errors.Is(err, ErrSlotNotLoggedIn) {
		t.Fatalf("no credentials err = %v, want ErrSlotNotLoggedIn", err)
	}
}

func TestResolveExplicitSlot(t *testing.T) {
	r, _ := newTestRegistry(&fakeReader{}, "2")
	if slot, err := r.Resolve(context.Background(), "2"); err != nil || slot.Home != "/h/.codex-2" {
		t.Fatalf("Resolve(2) = %v, %v", slot, err)
	}
	if _, err := r.Resolve(context.Background(), "3"); !errors.Is(err, ErrSlotNotLoggedIn) {
		t.Fatalf("Resolve(3) err = %v, want not signed in", err)
	}
	if _, err := r.Resolve(context.Background(), "9"); !errors.Is(err, ErrUnknownSlot) {
		t.Fatalf("Resolve(9) err = %v, want unknown", err)
	}
}

func TestQuotaCacheAndExhaustionExpiry(t *testing.T) {
	reset := time.Date(2026, 9, 30, 12, 30, 0, 0, time.UTC)
	reader := &fakeReader{quotas: map[string]Quota{"2": {Known: true, UsedPercent: 10}}}
	r, now := newTestRegistry(reader, "2")
	r.List(context.Background())
	r.List(context.Background())
	if reader.reads["2"] != 1 {
		t.Fatalf("reads = %d, want cached single read", reader.reads["2"])
	}
	r.MarkExhausted("2", &reset)
	if _, err := r.Pick(context.Background()); err == nil {
		t.Fatal("marked-exhausted slot was picked")
	}
	*now = reset.Add(time.Second)
	if slot, err := r.Pick(context.Background()); err != nil || slot.ID != "2" {
		t.Fatalf("after reset Pick = %v, %v; want slot 2 re-read", slot, err)
	}
}

func TestQuotaFromObservation(t *testing.T) {
	reset := time.Date(2026, 9, 30, 17, 0, 0, 0, time.UTC)
	q := QuotaFromObservation(ports.CodexCapacityObservation{Overall: &domain.CodexCapacityBucket{
		Primary:   &domain.CodexCapacityWindow{UsedPercent: 42},
		Secondary: &domain.CodexCapacityWindow{UsedPercent: 12},
	}})
	if !q.Known || q.Exhausted || q.UsedPercent != 42 {
		t.Fatalf("quota = %+v, want known 42%%", q)
	}
	q = QuotaFromObservation(ports.CodexCapacityObservation{Overall: &domain.CodexCapacityBucket{
		Reached: domain.CodexCapacityReached,
		Primary: &domain.CodexCapacityWindow{UsedPercent: 100, ResetsAt: &reset},
	}})
	if !q.Exhausted || q.ResetsAt == nil || !q.ResetsAt.Equal(reset) {
		t.Fatalf("quota = %+v, want exhausted until %v", q, reset)
	}
}

func TestQuotaResetIgnoresWindowsThatAreNotFull(t *testing.T) {
	fiveHour := time.Date(2026, 9, 30, 5, 22, 0, 0, time.UTC)
	weekly := time.Date(2026, 10, 3, 8, 13, 0, 0, time.UTC)
	q := QuotaFromObservation(ports.CodexCapacityObservation{Overall: &domain.CodexCapacityBucket{
		Reached:   domain.CodexCapacityReached,
		Primary:   &domain.CodexCapacityWindow{UsedPercent: 100, ResetsAt: &fiveHour},
		Secondary: &domain.CodexCapacityWindow{UsedPercent: 38, ResetsAt: &weekly},
	}})
	if !q.Exhausted || q.ResetsAt == nil || !q.ResetsAt.Equal(fiveHour) {
		t.Fatalf("resetsAt = %v, want the full 5h window's reset %v (not the weekly one)", q.ResetsAt, fiveHour)
	}
	if q.Primary == nil || q.Primary.UsedPercent != 100 || q.Secondary == nil || q.Secondary.UsedPercent != 38 {
		t.Fatalf("windows = %+v %+v", q.Primary, q.Secondary)
	}
}

func TestDefaultSlotsAndOverride(t *testing.T) {
	slots := DefaultSlots("/home/u", func(string) string { return "" })
	if len(slots) != 3 || slots[1].ID != "2" {
		t.Fatalf("default slots = %+v", slots)
	}
	slots = DefaultSlots("/home/u", func(string) string { return "a=/x, b = /y ,bad" })
	if len(slots) != 2 || slots[0].ID != "a" || slots[1].ID != "b" {
		t.Fatalf("override slots = %+v", slots)
	}
}
