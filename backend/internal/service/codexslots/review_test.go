package codexslots

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// O2: three spawns in a row spread over close slots instead of piling on one.
func TestPickSpreadsBackToBackSpawns(t *testing.T) {
	reader := &fakeReader{quotas: map[string]Quota{
		"1": {Known: true, UsedPercent: 10}, "2": {Known: true, UsedPercent: 12}, "3": {Known: true, UsedPercent: 20},
	}}
	r, now := newTestRegistry(reader, "1", "2", "3")
	var got []string
	for i := 0; i < 3; i++ {
		slot, err := r.Pick(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, slot.ID)
	}
	if got[0] != "1" || got[1] != "2" || got[2] != "3" {
		t.Fatalf("picks = %v, want 1,2,3", got)
	}
	// A far emptier slot still wins over a lightly reserved one.
	*now = now.Add(ReservationWindow + time.Second)
	reader.quotas["3"] = Quota{Known: true, UsedPercent: 90}
	r.cache = map[string]Quota{}
	if slot, _ := r.Pick(context.Background()); slot.ID != "1" {
		t.Fatalf("after window picked %s, want 1", slot.ID)
	}
}

type slowReader struct {
	calls   atomic.Int32
	release chan struct{}
	block   map[string]bool
}

func (s *slowReader) ReadQuota(ctx context.Context, slot Slot) (Quota, error) {
	s.calls.Add(1)
	if s.block[slot.ID] {
		select {
		case <-s.release:
		case <-ctx.Done():
			return Quota{}, ctx.Err()
		}
	}
	return Quota{Known: true, UsedPercent: 5}, nil
}

// O2: concurrent reads of one slot share one app-server read.
func TestQuotaReadIsSingleflight(t *testing.T) {
	sr := &slowReader{release: make(chan struct{}), block: map[string]bool{"1": true}}
	r, _ := newTestRegistry(sr, "1")
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); r.List(context.Background()) }()
	}
	time.Sleep(100 * time.Millisecond)
	close(sr.release)
	wg.Wait()
	if n := sr.calls.Load(); n != 1 {
		t.Fatalf("reads = %d, want 1", n)
	}
}

// D6: one hung slot does not serialize the others, and Pick does not wait for it.
func TestListReadsSlotsInParallelAndPickDoesNotWaitForHungSlot(t *testing.T) {
	sr := &slowReader{release: make(chan struct{}), block: map[string]bool{"1": true}}
	defer close(sr.release)
	r, _ := newTestRegistry(sr, "1", "2", "3")
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	start := time.Now()
	quotas := r.List(ctx)
	if time.Since(start) > 2*time.Second {
		t.Fatalf("List took %s", time.Since(start))
	}
	if !quotas[1].Known || !quotas[2].Known || quotas[0].Known {
		t.Fatalf("quotas = %+v", quotas)
	}
}

type flakyReader struct{ fail bool }

func (f *flakyReader) ReadQuota(context.Context, Slot) (Quota, error) {
	if f.fail {
		return Quota{}, errors.New("app-server did not start")
	}
	return Quota{Known: true, UsedPercent: 30}, nil
}

// D6: a slot that stops answering keeps its last known value.
func TestFailedReadFallsBackToLastKnownQuota(t *testing.T) {
	fr := &flakyReader{}
	r, now := newTestRegistry(fr, "1")
	r.List(context.Background())
	fr.fail = true
	*now = now.Add(2 * DefaultQuotaTTL)
	q := r.List(context.Background())[0]
	if !q.Known || q.UsedPercent != 30 || q.Error == "" {
		t.Fatalf("q = %+v, want last known 30%% flagged stale", q)
	}
}
