package controllers

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/go-chi/chi/v5"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
	sessionsvc "github.com/aoagents/agent-orchestrator/backend/internal/service/session"
)

type recordingQueue struct {
	cfg       ports.SpawnConfig
	retryAt   time.Time
	cancelErr error
	cancelled string
}

func (q *recordingQueue) Cancel(id string) error { q.cancelled = id; return q.cancelErr }

func (q *recordingQueue) Enqueue(cfg ports.SpawnConfig, retryAt time.Time) codexslots.QueuedSpawn {
	q.cfg, q.retryAt = cfg, retryAt
	return codexslots.QueuedSpawn{ID: "codexq-1", RetryAt: retryAt}
}

func (q *recordingQueue) List() []codexslots.QueuedSpawn { return nil }

func TestQueueCodexSpawnOnlyForExhaustedSlots(t *testing.T) {
	at := time.Date(2026, 9, 30, 15, 0, 0, 0, time.UTC)
	full := apierr.New(apierr.KindTooManyRequests, sessionsvc.CodexSlotsExhaustedCode, "full", map[string]any{"retryAt": at.Format(time.RFC3339)})
	queue := &recordingQueue{}
	c := &SessionsController{CodexQueue: queue}

	w := httptest.NewRecorder()
	if !c.queueCodexSpawn(w, ports.SpawnConfig{ProjectID: "orktest", CodexSlot: "auto"}, full) {
		t.Fatal("exhausted spawn was not queued")
	}
	if w.Code != http.StatusAccepted || !queue.retryAt.Equal(at) || queue.cfg.ProjectID != "orktest" {
		t.Fatalf("status %d retryAt %v cfg %+v", w.Code, queue.retryAt, queue.cfg)
	}
	if c.queueCodexSpawn(httptest.NewRecorder(), ports.SpawnConfig{}, errors.New("boom")) {
		t.Fatal("ordinary failure was queued")
	}
	if got, ok := CodexSlotsRetryAt(&codexslots.ExhaustedError{RetryAt: at}); !ok || !got.Equal(at) {
		t.Fatalf("raw ExhaustedError = %v %v", got, ok)
	}
}

type fixedSlots []codexslots.Quota

func (f fixedSlots) List(context.Context) []codexslots.Quota { return f }

func TestCodexSlotsResponseFollowsPanelContract(t *testing.T) {
	reset := time.Date(2026, 9, 30, 17, 0, 0, 0, time.UTC)
	minutes := int64(300)
	c := &CodexSlotsController{Slots: fixedSlots{{
		Slot: codexslots.Slot{ID: "2", Home: "C:/Users/me/.codex-2"}, LoggedIn: true, Known: true,
		Account: "me@example.com", PlanType: "plus", UsedPercent: 42,
		Primary:   &codexslots.Window{UsedPercent: 42, WindowMinutes: &minutes, ResetsAt: &reset},
		Secondary: &codexslots.Window{UsedPercent: 7},
	}}}
	w := httptest.NewRecorder()
	c.list(w, httptest.NewRequest(http.MethodGet, "/api/v1/codex-slots", nil))
	var body struct {
		Slots []map[string]any `json:"slots"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || len(body.Slots) != 1 {
		t.Fatalf("decode %s: %v", w.Body.String(), err)
	}
	s := body.Slots[0]
	for key, want := range map[string]any{"slot": "2", "codexHome": "C:/Users/me/.codex-2", "account": "me@example.com", "planType": "plus", "exhausted": false, "error": ""} {
		if s[key] != want {
			t.Fatalf("%s = %#v, want %#v (body %s)", key, s[key], want, w.Body.String())
		}
	}
	primary, _ := s["primary"].(map[string]any)
	if primary["usedPercent"] != float64(42) || primary["windowMinutes"] != float64(300) || primary["resetsAt"] != "2026-09-30T17:00:00Z" {
		t.Fatalf("primary = %#v", primary)
	}
	if _, ok := s["secondary"].(map[string]any); !ok {
		t.Fatalf("secondary missing: %s", w.Body.String())
	}
}

func TestCodexSlotsResponseShowsCreditsExhaustion(t *testing.T) {
	retry := time.Date(2026, 9, 30, 23, 0, 0, 0, time.UTC)
	c := &CodexSlotsController{Slots: fixedSlots{{
		Slot: codexslots.Slot{ID: "1", Home: "C:/Users/me/.codex"}, LoggedIn: true, Known: true, Exhausted: true,
		ExhaustedReason: codexslots.ReasonCredits, Error: "exhausted: credits — Your workspace is out of credits", ResetsAt: &retry,
	}}}
	w := httptest.NewRecorder()
	c.list(w, httptest.NewRequest(http.MethodGet, "/api/v1/codex-slots", nil))
	var body struct {
		Slots []map[string]any `json:"slots"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || len(body.Slots) != 1 {
		t.Fatalf("decode %s: %v", w.Body.String(), err)
	}
	s := body.Slots[0]
	if s["exhausted"] != true || s["exhaustedReason"] != "credits" || s["error"] != "exhausted: credits — Your workspace is out of credits" {
		t.Fatalf("slot = %s", w.Body.String())
	}
}

func TestCancelQueuedCodexSpawnRoute(t *testing.T) {
	for _, tc := range []struct {
		err  error
		want int
	}{{nil, http.StatusNoContent}, {codexslots.ErrQueuedNotFound, http.StatusNotFound}, {codexslots.ErrQueuedRunning, http.StatusConflict}} {
		queue := &recordingQueue{cancelErr: tc.err}
		router := chi.NewRouter()
		(&CodexSlotsController{Slots: fixedSlots{}, Queue: queue}).Register(router)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/codex-slots/queue/codexq-1", nil))
		if w.Code != tc.want || queue.cancelled != "codexq-1" {
			t.Fatalf("err %v: status %d (want %d), cancelled %q", tc.err, w.Code, tc.want, queue.cancelled)
		}
	}
}
