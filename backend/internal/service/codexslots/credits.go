package codexslots

// Credit exhaustion. A team/workspace account whose workspace ran out of
// credits still reports an empty rate-limit read (account/rateLimits/read:
// usedPercent low, credits.hasCredits=false exactly like a healthy Plus
// account, rateLimitReachedType=null, ordinaryUsageAllowed=true; observed
// 2026-09-30). The read cannot tell such a slot apart, so the registry learns
// it from the provider error of a real turn and remembers it on disk: the slot
// is skipped until CreditRetry has passed, then one real turn probes it again.

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// CreditRetry is how long a credit-exhausted slot is skipped when the
// provider gives no reset time; after it, the next pick may try it again.
const CreditRetry = 6 * time.Hour

// Exhaustion reasons shown as `exhausted: <reason>` in the slot error.
const (
	ReasonCredits = "credits"
	ReasonQuota   = "quota"
)

// ClassifyProviderError maps provider error text to an exhaustion reason:
// ReasonCredits for "out of credits"/402/entitlement, ReasonQuota for
// 429/usage-limit, "" for anything else (transient or unrelated).
func ClassifyProviderError(msg string) string {
	m := strings.ToLower(msg)
	if creditsRe.MatchString(m) {
		return ReasonCredits
	}
	if quotaRe.MatchString(m) {
		return ReasonQuota
	}
	return ""
}

var (
	creditsRe = regexp.MustCompile(`out of credits|credits?[_ ]depleted|insufficient credits|payment required|\b402\b|entitlement|not entitled`)
	quotaRe   = regexp.MustCompile(`usage[_ ]limit|rate limit reached|\b429\b|too many requests|insufficient_quota`)
)

// creditMark is one persisted exhaustion learned from a provider error.
type creditMark struct {
	Reason  string    `json:"reason"`
	Detail  string    `json:"detail,omitempty"`
	Since   time.Time `json:"since"`
	RetryAt time.Time `json:"retryAt"`
}

// SetStatePath enables persistence of provider-learned exhaustion (for
// example `<data>/codex-slots.json`) and loads marks written earlier.
func (r *Registry) SetStatePath(path string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.statePath = path
	b, err := os.ReadFile(path)
	if err != nil {
		return
	}
	marks := map[string]creditMark{}
	if json.Unmarshal(b, &marks) == nil {
		r.marks = marks
	}
}

func (r *Registry) saveMarksLocked() {
	if r.statePath == "" {
		return
	}
	b, err := json.MarshalIndent(r.marks, "", "  ")
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(r.statePath), 0o755)
	tmp := r.statePath + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		_ = os.Rename(tmp, r.statePath)
	}
}

// ReportProviderError records a provider error seen during a real turn of the
// slot. Credit/entitlement errors mark the slot `exhausted: credits` (kept
// across daemon restarts) until resetAt or, when unknown, CreditRetry; quota
// errors mark it until resetAt. It returns the reason it recorded, or "".
func (r *Registry) ReportProviderError(slotID, msg string, resetAt *time.Time) string {
	reason := ClassifyProviderError(msg)
	if reason == "" {
		return ""
	}
	slot, ok := r.Find(slotID)
	if !ok {
		return ""
	}
	now := r.now()
	retry := now.Add(CreditRetry)
	if resetAt != nil && resetAt.After(now) {
		retry = *resetAt
	} else if reason == ReasonQuota {
		retry = now.Add(fallbackRetry)
	}
	detail := strings.TrimSpace(msg)
	if runes := []rune(detail); len(runes) > 200 {
		detail = string(runes[:200]) + "..."
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.marks == nil {
		r.marks = map[string]creditMark{}
	}
	r.marks[slot.ID] = creditMark{Reason: reason, Detail: detail, Since: now, RetryAt: retry}
	r.saveMarksLocked()
	delete(r.cache, slot.ID)
	return reason
}

// ReportHomeError is ReportProviderError for callers that only know the
// slot's CODEX_HOME (playbook codex workers).
func (r *Registry) ReportHomeError(home, msg string) string {
	clean := filepath.Clean(home)
	for _, slot := range r.slots {
		if strings.EqualFold(filepath.Clean(slot.Home), clean) {
			return r.ReportProviderError(slot.ID, msg, nil)
		}
	}
	return ""
}

// ClearProviderError forgets a learned exhaustion (for example after a turn
// on the slot succeeded).
func (r *Registry) ClearProviderError(slotID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.marks[slotID]; !ok {
		return
	}
	delete(r.marks, slotID)
	r.saveMarksLocked()
	delete(r.cache, slotID)
}

// applyMark overlays a live provider-learned exhaustion on a quota read.
func (r *Registry) applyMark(q Quota, now time.Time) Quota {
	r.mu.Lock()
	mark, ok := r.marks[q.ID]
	r.mu.Unlock()
	if !ok || !now.Before(mark.RetryAt) || !q.LoggedIn {
		return q
	}
	retry := mark.RetryAt
	q.Known, q.Exhausted, q.UsedPercent, q.ResetsAt = true, true, 100, &retry
	q.ExhaustedReason = mark.Reason
	q.Error = "exhausted: " + mark.Reason
	if mark.Detail != "" {
		q.Error += " — " + mark.Detail
	}
	return q
}
