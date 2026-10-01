package controllers

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apispec"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/envelope"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/voice"
)

// VoiceService supervises the local whisper.cpp server behind the renderer's
// speech-to-prompt button.
type VoiceService interface {
	Status(ctx context.Context) voice.Status
	Start(ctx context.Context) (voice.Status, error)
}

// VoiceController serves the voice status/start routes.
type VoiceController struct {
	Svc VoiceService
}

// Register mounts the voice routes on the supplied router.
func (c *VoiceController) Register(r chi.Router) {
	r.Get("/voice", c.status)
	r.Post("/voice/start", c.start)
}

func (c *VoiceController) status(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, http.MethodGet, "/api/v1/voice")
		return
	}
	envelope.WriteJSON(w, http.StatusOK, voiceResponse(c.Svc.Status(r.Context())))
}

// start answers 200 even when the feature is unavailable or the child failed:
// the body's reason is what the renderer shows, and a missing model is a
// configuration state, not a request error.
func (c *VoiceController) start(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, http.MethodPost, "/api/v1/voice/start")
		return
	}
	st, _ := c.Svc.Start(r.Context())
	envelope.WriteJSON(w, http.StatusOK, voiceResponse(st))
}

func voiceResponse(st voice.Status) VoiceStatusResponse {
	return VoiceStatusResponse{Available: st.Available, Running: st.Running, Starting: st.Starting, URL: st.URL, Language: voice.Language, Reason: st.Reason}
}
