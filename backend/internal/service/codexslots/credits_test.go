package codexslots

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestClassifyProviderError(t *testing.T) {
	for msg, want := range map[string]string{
		"Your workspace is out of credits":              ReasonCredits,
		"unexpected status 402 Payment Required":        ReasonCredits,
		"workspace_member_credits_depleted":             ReasonCredits,
		"account is not entitled to use this model":     ReasonCredits,
		"You've hit your usage limit. Try again at 5pm": ReasonQuota,
		"HTTP 429 Too Many Requests":                    ReasonQuota,
		"stream disconnected before completion":         "",
		"listening on port 40221":                       "",
	} {
		if got := ClassifyProviderError(msg); got != want {
			t.Errorf("ClassifyProviderError(%q) = %q, want %q", msg, got, want)
		}
	}
}

// A workspace out of credits reads as an empty quota; the provider error of a
// real turn must make Pick skip it, visibly, and survive a daemon restart.
func TestCreditsErrorMarksSlotUntilRetryAndPersists(t *testing.T) {
	reader := &fakeReader{quotas: map[string]Quota{
		"1": {Known: true, UsedPercent: 0},
		"2": {Known: true, UsedPercent: 60},
	}}
	r, now := newTestRegistry(reader, "1", "2")
	state := filepath.Join(t.TempDir(), "codex-slots.json")
	r.SetStatePath(state)
	if slot, _ := r.Pick(context.Background()); slot.ID != "1" {
		t.Fatalf("before: picked %s, want the emptier slot 1", slot.ID)
	}

	if reason := r.ReportProviderError("1", "Your workspace is out of credits", nil); reason != ReasonCredits {
		t.Fatalf("reason = %q", reason)
	}
	slot, err := r.Pick(context.Background())
	if err != nil || slot.ID != "2" {
		t.Fatalf("after credits error: Pick = %v, %v; want slot 2", slot, err)
	}
	q := r.List(context.Background())[0]
	if !q.Exhausted || q.ExhaustedReason != ReasonCredits || !strings.HasPrefix(q.Error, "exhausted: credits") {
		t.Fatalf("slot 1 view = %+v", q)
	}
	if q.ResetsAt == nil || !q.ResetsAt.Equal(now.Add(CreditRetry)) {
		t.Fatalf("retry = %v, want now+6h", q.ResetsAt)
	}

	// A new registry (daemon restart) still skips slot 1.
	r2, now2 := newTestRegistry(reader, "1", "2")
	*now2 = *now
	r2.SetStatePath(state)
	if slot, _ := r2.Pick(context.Background()); slot.ID != "2" {
		t.Fatalf("after restart picked %s, want 2", slot.ID)
	}
	// After 6 hours the slot is probed again.
	*now2 = now.Add(CreditRetry + time.Minute)
	if slot, _ := r2.Pick(context.Background()); slot.ID != "1" {
		t.Fatalf("after retry window picked %s, want 1 again", slot.ID)
	}
}

func TestCreditsAllSlotsReturnsExhaustedWithRetry(t *testing.T) {
	r, now := newTestRegistry(&fakeReader{quotas: map[string]Quota{"1": {Known: true}}}, "1")
	r.ReportProviderError("1", "402 Payment Required", nil)
	_, err := r.Pick(context.Background())
	var full *ExhaustedError
	if !errors.As(err, &full) || !full.RetryAt.Equal(now.Add(CreditRetry)) {
		t.Fatalf("Pick err = %v", err)
	}
}

func TestReportHomeErrorAndUnrelatedErrors(t *testing.T) {
	r, _ := newTestRegistry(&fakeReader{quotas: map[string]Quota{"1": {Known: true}, "2": {Known: true, UsedPercent: 50}}}, "1", "2")
	if got := r.ReportHomeError("/h/.codex", "connection reset by peer"); got != "" {
		t.Fatalf("unrelated error recorded as %q", got)
	}
	if got := r.ReportHomeError("/h/.codex/", "out of credits"); got != ReasonCredits {
		t.Fatalf("home error = %q", got)
	}
	if slot, _ := r.Pick(context.Background()); slot.ID != "2" {
		t.Fatalf("picked %s", slot.ID)
	}
	r.ClearProviderError("1")
	if slot, _ := r.Pick(context.Background()); slot.ID != "1" {
		t.Fatalf("after clear picked %s", slot.ID)
	}
}

// A quota read that itself fails with a credits error is remembered too.
func TestQuotaReadCreditsErrorIsRemembered(t *testing.T) {
	reader := &fakeReader{errs: map[string]error{"1": errors.New("workspace out of credits")}, quotas: map[string]Quota{"2": {Known: true}}}
	r, _ := newTestRegistry(reader, "1", "2")
	if slot, _ := r.Pick(context.Background()); slot.ID != "2" {
		t.Fatalf("picked %s", slot.ID)
	}
	reader.errs = nil
	r.cache = map[string]Quota{}
	if q := r.List(context.Background())[0]; q.ExhaustedReason != ReasonCredits {
		t.Fatalf("mark lost after a clean read: %+v", q)
	}
}
