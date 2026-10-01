package codexslots

import (
	"context"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

// readTimeout bounds one app-server quota read.
const readTimeout = 45 * time.Second

// AppServerReader reads a slot's quota with `codex app-server`
// account/rateLimits/read, using the slot as CODEX_HOME.
type AppServerReader struct {
	Factory ports.CodexAccountClientFactory
}

// ReadQuota implements QuotaReader.
func (a AppServerReader) ReadQuota(ctx context.Context, slot Slot) (Quota, error) {
	ctx, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()
	client, err := a.Factory.Open(ctx, ports.CodexAccountContext{Home: slot.Home})
	if err != nil {
		return Quota{}, err
	}
	defer func() { _ = client.Close() }()
	observation, err := client.ReadCapacity(ctx)
	if err != nil {
		return Quota{}, err
	}
	q := QuotaFromObservation(observation)
	// Best effort: the account e-mail is display-only. refreshToken=false
	// keeps the read from touching the slot's credential.
	if account, err := client.Read(ctx, false); err == nil && account.Email != nil {
		q.Account = *account.Email
	}
	return q, nil
}

// QuotaFromObservation reduces provider buckets to used share, exhaustion and
// the reset time that ends the exhaustion.
func QuotaFromObservation(observation ports.CodexCapacityObservation) Quota {
	q := Quota{Known: observation.Overall != nil}
	if observation.Plan != nil {
		q.PlanType = *observation.Plan
	}
	if observation.Overall != nil {
		q.Primary = windowOf(observation.Overall.Primary)
		q.Secondary = windowOf(observation.Overall.Secondary)
	}
	buckets := make([]domain.CodexCapacityBucket, 0, 1+len(observation.AdditionalBuckets))
	if observation.Overall != nil {
		buckets = append(buckets, *observation.Overall)
	}
	buckets = append(buckets, observation.AdditionalBuckets...)
	for i, bucket := range buckets {
		overall := i == 0 && observation.Overall != nil
		for _, window := range []*domain.CodexCapacityWindow{bucket.Primary, bucket.Secondary} {
			if window == nil {
				continue
			}
			if overall && window.UsedPercent > q.UsedPercent {
				q.UsedPercent = window.UsedPercent
			}
			if window.UsedPercent >= 100 {
				q.Exhausted = true
				q.ResetsAt = laterReset(q.ResetsAt, window.ResetsAt)
			}
		}
		if overall && bucket.Reached == domain.CodexCapacityReached && !q.Exhausted {
			// Reached without a full window: the earliest reset is the first
			// moment the account may accept work again; a later check re-reads.
			q.Exhausted = true
			for _, window := range []*domain.CodexCapacityWindow{bucket.Primary, bucket.Secondary} {
				if window != nil {
					q.ResetsAt = earlierReset(q.ResetsAt, window.ResetsAt)
				}
			}
		}
	}
	if q.Exhausted {
		q.UsedPercent = 100
	}
	return q
}

func windowOf(w *domain.CodexCapacityWindow) *Window {
	if w == nil {
		return nil
	}
	return &Window{UsedPercent: w.UsedPercent, WindowMinutes: w.WindowDurationMinutes, ResetsAt: w.ResetsAt}
}

func earlierReset(current, next *time.Time) *time.Time {
	if next == nil {
		return current
	}
	if current == nil || next.Before(*current) {
		t := *next
		return &t
	}
	return current
}

// laterReset keeps the latest reset: an account is usable only after every
// exhausted window has reset.
func laterReset(current, next *time.Time) *time.Time {
	if next == nil {
		return current
	}
	if current == nil || next.After(*current) {
		t := *next
		return &t
	}
	return current
}
