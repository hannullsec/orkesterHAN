package controllers

import (
	"context"
	"net/http"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apispec"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/envelope"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/ccusage"
)

// CcusageService is the controller-facing ccusage read contract (Orkestra A7).
type CcusageService interface {
	Report(ctx context.Context, refresh bool) (ccusage.Report, error)
}

// CcusageReportResponse is the body of GET /api/v1/usage/ccusage.
type CcusageReportResponse = ccusage.Report

// CcusageQuery carries the optional cache bypass flag.
type CcusageQuery struct {
	Refresh bool `query:"refresh,omitempty" description:"Bypass the five minute cache and re-run ccusage."`
}

func (c *UsageController) getCcusage(w http.ResponseWriter, r *http.Request) {
	if c.Ccusage == nil {
		apispec.NotImplemented(w, r, "GET", "/api/v1/usage/ccusage")
		return
	}
	report, err := c.Ccusage.Report(r.Context(), r.URL.Query().Get("refresh") == "true")
	if err != nil {
		c.Log.WarnContext(r.Context(), "failed to read ccusage report", "error", err)
		envelope.WriteError(w, r, err)
		return
	}
	envelope.WriteJSON(w, http.StatusOK, report)
}
