package controllers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	playbooksvc "github.com/aoagents/agent-orchestrator/backend/internal/service/playbook"
)

type fakePlaybookSvc struct {
	PlaybookService
	cancelled []string
}

func (f *fakePlaybookSvc) Cancel(_ context.Context, id string) (playbooksvc.Run, error) {
	if id != "pb_1" {
		return playbooksvc.Run{}, apierr.Conflict("PLAYBOOK_RUN_NOT_RUNNING", "Playbook run is not running", nil)
	}
	f.cancelled = append(f.cancelled, id)
	return playbooksvc.Run{ID: id, Status: playbooksvc.RunRunning}, nil
}

// Orkestra O6: POST /playbook-runs/{runId}/cancel stops a run.
func TestPlaybookCancelRoute(t *testing.T) {
	svc := &fakePlaybookSvc{}
	r := chi.NewRouter()
	(&PlaybooksController{Svc: svc}).Register(r)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/playbook-runs/pb_1/cancel", nil))
	if rec.Code != http.StatusAccepted || !strings.Contains(rec.Body.String(), `"id":"pb_1"`) || len(svc.cancelled) != 1 {
		t.Fatalf("cancel = %d %s (%v)", rec.Code, rec.Body, svc.cancelled)
	}

	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/playbook-runs/pb_bitti/cancel", nil))
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "PLAYBOOK_RUN_NOT_RUNNING") {
		t.Fatalf("finished cancel = %d %s", rec.Code, rec.Body)
	}
}
