package controllers

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/ccusage"
)

type stubCcusage struct{ refresh []bool }

func (s *stubCcusage) Report(_ context.Context, refresh bool) (ccusage.Report, error) {
	s.refresh = append(s.refresh, refresh)
	return ccusage.Report{Available: true, Since: "2026-09-24", Sources: []ccusage.Source{{
		Name: "s2", Agent: "codex", Today: ccusage.Totals{TotalTokens: 1863894, CostUSD: 2.87},
	}}}, nil
}

func TestGetCcusage(t *testing.T) {
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	serve := func(c *UsageController, target string) *httptest.ResponseRecorder {
		r := chi.NewRouter()
		c.Register(r)
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		return rec
	}
	if rec := serve(&UsageController{Log: log}, "/usage/ccusage"); rec.Code != http.StatusNotImplemented {
		t.Fatalf("nil service status = %d", rec.Code)
	}
	stub := &stubCcusage{}
	rec := serve(&UsageController{Ccusage: stub, Log: log}, "/usage/ccusage?refresh=true")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d body=%s", rec.Code, rec.Body)
	}
	var body struct {
		Available bool `json:"available"`
		Sources   []struct {
			Name  string `json:"name"`
			Today struct {
				TotalTokens int64   `json:"totalTokens"`
				CostUSD     float64 `json:"costUsd"`
			} `json:"today"`
		} `json:"sources"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.Available || len(body.Sources) != 1 || body.Sources[0].Today.TotalTokens != 1863894 {
		t.Fatalf("body = %+v", body)
	}
	if len(stub.refresh) != 1 || !stub.refresh[0] {
		t.Fatalf("refresh flags = %v", stub.refresh)
	}
}
