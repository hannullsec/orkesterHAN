package controllers

// Orkestra: Codex slot listing and the full-quota spawn queue (PLAN A6).

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apispec"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/envelope"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
	sessionsvc "github.com/aoagents/agent-orchestrator/backend/internal/service/session"
)

// CodexSpawnQueue holds spawns until a Codex slot resets.
type CodexSpawnQueue interface {
	Enqueue(cfg ports.SpawnConfig, retryAt time.Time) codexslots.QueuedSpawn
	List() []codexslots.QueuedSpawn
	Cancel(id string) error
}

// CodexQueueIDParam identifies a queued Codex spawn.
type CodexQueueIDParam struct {
	QueueID string `path:"queueId" description:"Queued spawn identifier."`
}

// CodexSlotLister reports every configured slot's quota.
type CodexSlotLister interface {
	List(ctx context.Context) []codexslots.Quota
}

// CodexQueuedSpawnView is a spawn waiting for a Codex slot to reset.
type CodexQueuedSpawnView struct {
	ID          string    `json:"id"`
	ProjectID   string    `json:"projectId,omitempty"`
	DisplayName string    `json:"displayName,omitempty"`
	RetryAt     time.Time `json:"retryAt"`
	Attempts    int       `json:"attempts"`
	LastError   string    `json:"lastError,omitempty"`
	// Running is true while the spawn is being attempted; it cannot be cancelled then.
	Running bool `json:"running"`
}

// CodexSlotView is one Codex account slot and its last quota read. Field
// names follow the A7 panel contract (slot, codexHome, account, planType,
// exhausted, error, primary, secondary); the rest are additive.
type CodexSlotView struct {
	Slot      string `json:"slot"`
	CodexHome string `json:"codexHome"`
	Account   string `json:"account,omitempty"`
	PlanType  string `json:"planType,omitempty"`
	Exhausted bool   `json:"exhausted"`
	// ExhaustedReason is "credits" or "quota" when learned from a provider error.
	ExhaustedReason string               `json:"exhaustedReason,omitempty"`
	Error           string               `json:"error"`
	Primary         *CodexSlotWindowView `json:"primary,omitempty"`
	Secondary       *CodexSlotWindowView `json:"secondary,omitempty"`
	LoggedIn        bool                 `json:"loggedIn"`
	Known           bool                 `json:"known"`
	UsedPercent     float64              `json:"usedPercent"`
	ResetsAt        *time.Time           `json:"resetsAt,omitempty"`
	CheckedAt       time.Time            `json:"checkedAt"`
}

// CodexSlotWindowView is one rate-limit window of a slot's overall bucket.
type CodexSlotWindowView struct {
	UsedPercent   float64    `json:"usedPercent"`
	WindowMinutes *int64     `json:"windowMinutes,omitempty"`
	ResetsAt      *time.Time `json:"resetsAt,omitempty"`
}

func slotWindowView(w *codexslots.Window) *CodexSlotWindowView {
	if w == nil {
		return nil
	}
	return &CodexSlotWindowView{UsedPercent: w.UsedPercent, WindowMinutes: w.WindowMinutes, ResetsAt: w.ResetsAt}
}

// CodexSlotsResponse is the body of GET /api/v1/codex-slots.
type CodexSlotsResponse struct {
	Slots []CodexSlotView        `json:"slots"`
	Queue []CodexQueuedSpawnView `json:"queue"`
}

// CodexSlotsController exposes Orkestra's Codex slots.
type CodexSlotsController struct {
	Slots CodexSlotLister
	Queue CodexSpawnQueue
}

// Register mounts the codex-slots routes.
func (c *CodexSlotsController) Register(r chi.Router) {
	r.Get("/codex-slots", c.list)
	r.Delete("/codex-slots/queue/{queueId}", c.cancelQueued)
}

func (c *CodexSlotsController) cancelQueued(w http.ResponseWriter, r *http.Request) {
	if c == nil || c.Queue == nil {
		apispec.NotImplemented(w, r, "DELETE", "/api/v1/codex-slots/queue/{queueId}")
		return
	}
	switch err := c.Queue.Cancel(chi.URLParam(r, "queueId")); {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, codexslots.ErrQueuedNotFound):
		envelope.WriteError(w, r, apierr.NotFound("CODEX_QUEUE_NOT_FOUND", "Queued spawn not found"))
	case errors.Is(err, codexslots.ErrQueuedRunning):
		envelope.WriteError(w, r, apierr.Conflict("CODEX_QUEUE_RUNNING", "The queued spawn is already starting", nil))
	default:
		envelope.WriteError(w, r, err)
	}
}

func (c *CodexSlotsController) list(w http.ResponseWriter, r *http.Request) {
	if c == nil || c.Slots == nil {
		apispec.NotImplemented(w, r, "GET", "/api/v1/codex-slots")
		return
	}
	resp := CodexSlotsResponse{Slots: []CodexSlotView{}, Queue: []CodexQueuedSpawnView{}}
	for _, q := range c.Slots.List(r.Context()) {
		resp.Slots = append(resp.Slots, CodexSlotView{
			Slot: q.ID, CodexHome: q.Home, Account: q.Account, PlanType: q.PlanType,
			Exhausted: q.Exhausted, ExhaustedReason: q.ExhaustedReason, Error: q.Error, Primary: slotWindowView(q.Primary), Secondary: slotWindowView(q.Secondary),
			LoggedIn: q.LoggedIn, Known: q.Known, UsedPercent: q.UsedPercent, ResetsAt: q.ResetsAt, CheckedAt: q.CheckedAt,
		})
	}
	if c.Queue != nil {
		for _, item := range c.Queue.List() {
			resp.Queue = append(resp.Queue, queuedView(item))
		}
	}
	envelope.WriteJSON(w, http.StatusOK, resp)
}

func queuedView(item codexslots.QueuedSpawn) CodexQueuedSpawnView {
	return CodexQueuedSpawnView{ID: item.ID, ProjectID: item.ProjectID, DisplayName: item.DisplayName, RetryAt: item.RetryAt, Attempts: item.Attempts, LastError: item.LastError, Running: item.Running}
}

// CodexSlotsRetryAt reports whether err means "every Codex slot is full" and
// when the earliest slot resets.
func CodexSlotsRetryAt(err error) (time.Time, bool) {
	var exhausted *codexslots.ExhaustedError
	if errors.As(err, &exhausted) {
		return exhausted.RetryAt, true
	}
	var api *apierr.Error
	if !errors.As(err, &api) || api.Code != sessionsvc.CodexSlotsExhaustedCode {
		return time.Time{}, false
	}
	raw, _ := api.Details["retryAt"].(string)
	at, parseErr := time.Parse(time.RFC3339, raw)
	if parseErr != nil {
		return time.Time{}, false
	}
	return at, true
}

// queueCodexSpawn answers 202 and queues the spawn when every slot is full.
func (c *SessionsController) queueCodexSpawn(w http.ResponseWriter, cfg ports.SpawnConfig, err error) bool {
	if c.CodexQueue == nil {
		return false
	}
	retryAt, ok := CodexSlotsRetryAt(err)
	if !ok {
		return false
	}
	item := c.CodexQueue.Enqueue(cfg, retryAt)
	view := queuedView(item)
	envelope.WriteJSON(w, http.StatusAccepted, SpawnSessionResponse{Queued: &view})
	return true
}
