package controllers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/voice"
)

type fakeVoice struct{ started bool }

func (f *fakeVoice) Status(context.Context) voice.Status {
	if f.started {
		return voice.Status{Available: true, Running: true, URL: "http://127.0.0.1:5555"}
	}
	return voice.Status{Available: true}
}

func (f *fakeVoice) Start(context.Context) (voice.Status, error) {
	f.started = true
	return f.Status(context.Background()), nil
}

func TestVoiceStatusThenStart(t *testing.T) {
	r := chi.NewRouter()
	svc := &fakeVoice{}
	(&VoiceController{Svc: svc}).Register(r)

	call := func(method, path string) VoiceStatusResponse {
		t.Helper()
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s %s = %d %s", method, path, rec.Code, rec.Body)
		}
		var body VoiceStatusResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}

	if got := call(http.MethodGet, "/voice"); got.Running || got.URL != "" || !got.Available || got.Language != "tr" {
		t.Fatalf("status before start = %+v", got)
	}
	if got := call(http.MethodPost, "/voice/start"); !got.Running || got.URL != "http://127.0.0.1:5555" {
		t.Fatalf("start = %+v", got)
	}
}

func TestVoiceNilServiceIs501(t *testing.T) {
	r := chi.NewRouter()
	(&VoiceController{}).Register(r)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/voice", nil))
	if rec.Code != http.StatusNotImplemented {
		t.Fatalf("code = %d", rec.Code)
	}
}
