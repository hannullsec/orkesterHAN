package controllers

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apispec"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/envelope"
	playbooksvc "github.com/aoagents/agent-orchestrator/backend/internal/service/playbook"
)

// PlaybookService defines the Orkestra playbook operations exposed over HTTP.
type PlaybookService interface {
	Start(context.Context, playbooksvc.Options) (playbooksvc.Run, error)
	Get(context.Context, string) (playbooksvc.Run, error)
	List(context.Context) ([]playbooksvc.Run, error)
	NextFor(context.Context, string) ([]playbooksvc.Task, []playbooksvc.Task, error)
	Cancel(context.Context, string) (playbooksvc.Run, error)
}

// PlaybooksController serves the playbook run API (Orkestra A8).
type PlaybooksController struct{ Svc PlaybookService }

// StartPlaybookRunRequest starts a playbook run in the daemon.
type StartPlaybookRunRequest struct {
	Path      string `json:"path" description:"Absolute path of the playbook markdown file."`
	Dir       string `json:"dir,omitempty" description:"Absolute git working directory; defaults to the playbook's folder."`
	Engine    string `json:"engine,omitempty" enum:"claude,codex" description:"Worker CLI; defaults to claude."`
	Model     string `json:"model,omitempty"`
	CodexHome string `json:"codexHome,omitempty" description:"CODEX_HOME slot for codex workers."`
	CodexSlot string `json:"codexSlot,omitempty" description:"Orkestra A6 Codex slot for codex workers: auto (default) or a slot id; ignored with codexHome."`
	MaxRounds int    `json:"maxRounds,omitempty" minimum:"0" maximum:"3"`
	Parallel  int    `json:"parallel,omitempty" minimum:"0" maximum:"3"`
	Full      bool   `json:"full,omitempty" description:"Load the worker's full user config (MCP, settings, skills)."`
}

// PlaybookTaskResponse is one row of a run's task table.
type PlaybookTaskResponse struct {
	ID         string     `json:"id"`
	Goal       string     `json:"goal"`
	Accept     string     `json:"accept"`
	Files      string     `json:"files,omitempty"`
	Deps       []string   `json:"deps,omitempty"`
	Parallel   bool       `json:"parallel"`
	HITL       bool       `json:"hitl"`
	Status     string     `json:"status"`
	Round      int        `json:"round"`
	Summary    string     `json:"summary,omitempty"`
	LastError  string     `json:"lastError,omitempty"`
	Checkpoint string     `json:"checkpoint,omitempty"`
	Tokens     int64      `json:"tokens"`
	StartedAt  *time.Time `json:"startedAt,omitempty"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
}

// PlaybookRunResponse is a playbook run with its task table and digest.
type PlaybookRunResponse struct {
	ID             string                 `json:"id"`
	Path           string                 `json:"path"`
	Dir            string                 `json:"dir"`
	Engine         string                 `json:"engine"`
	Model          string                 `json:"model,omitempty"`
	MaxRounds      int                    `json:"maxRounds"`
	Parallel       int                    `json:"parallel"`
	Status         string                 `json:"status" enum:"running,completed,stopped,failed,interrupted"`
	StopReason     string                 `json:"stopReason,omitempty"`
	BaseCheckpoint string                 `json:"baseCheckpoint,omitempty"`
	LastCheckpoint string                 `json:"lastCheckpoint,omitempty"`
	Unsynced       string                 `json:"unsynced,omitempty" description:"Result commit not fast-forwarded into dir (HEAD moved or conflicting local edits); take it with git merge --ff-only."`
	Checkpoints    int                    `json:"checkpoints"`
	Tokens         int64                  `json:"tokens"`
	Digest         string                 `json:"digest,omitempty"`
	Log            []string               `json:"log"`
	Tasks          []PlaybookTaskResponse `json:"tasks"`
	StartedAt      time.Time              `json:"startedAt"`
	FinishedAt     *time.Time             `json:"finishedAt,omitempty"`
}

// PlaybookRunEnvelope wraps one run.
type PlaybookRunEnvelope struct {
	Run PlaybookRunResponse `json:"run"`
}

// ListPlaybookRunsResponse lists runs, newest first.
type ListPlaybookRunsResponse struct {
	Runs []PlaybookRunResponse `json:"runs"`
}

// PlaybookRunIDParam identifies a playbook run.
type PlaybookRunIDParam struct {
	RunID string `path:"runId" description:"Playbook run identifier."`
}

// PlaybookNextQuery names the playbook file to inspect.
type PlaybookNextQuery struct {
	Path string `query:"path" description:"Absolute path of the playbook markdown file."`
}

// PlaybookNextResponse is the deterministic next dispatch for a playbook file.
type PlaybookNextResponse struct {
	Dispatch []PlaybookTaskResponse `json:"dispatch"`
	Ready    []PlaybookTaskResponse `json:"ready"`
}

// Register mounts the playbook routes on r.
func (c *PlaybooksController) Register(r chi.Router) {
	r.Get("/playbook-runs", c.list)
	r.Post("/playbook-runs", c.start)
	r.Get("/playbook-runs/{runId}", c.get)
	r.Post("/playbook-runs/{runId}/cancel", c.cancel)
	r.Get("/playbooks/next", c.next)
}

func (c *PlaybooksController) cancel(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, "POST", "/api/v1/playbook-runs/{runId}/cancel")
		return
	}
	run, err := c.Svc.Cancel(r.Context(), chi.URLParam(r, "runId"))
	if err != nil {
		envelope.WriteError(w, r, err)
		return
	}
	envelope.WriteJSON(w, http.StatusAccepted, PlaybookRunEnvelope{Run: playbookRunResponse(run)})
}

func (c *PlaybooksController) start(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, "POST", "/api/v1/playbook-runs")
		return
	}
	var req StartPlaybookRunRequest
	if err := decodeJSONStrict(r, &req); err != nil {
		envelope.WriteAPIError(w, r, http.StatusBadRequest, "bad_request", "INVALID_JSON", "Invalid JSON body", nil)
		return
	}
	run, err := c.Svc.Start(r.Context(), playbooksvc.Options{Path: req.Path, Dir: req.Dir, Engine: req.Engine, Model: req.Model,
		CodexHome: req.CodexHome, CodexSlot: req.CodexSlot, MaxRounds: req.MaxRounds, Parallel: req.Parallel, Full: req.Full})
	if err != nil {
		envelope.WriteError(w, r, err)
		return
	}
	envelope.WriteJSON(w, http.StatusAccepted, PlaybookRunEnvelope{Run: playbookRunResponse(run)})
}

func (c *PlaybooksController) get(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, "GET", "/api/v1/playbook-runs/{runId}")
		return
	}
	run, err := c.Svc.Get(r.Context(), chi.URLParam(r, "runId"))
	if err != nil {
		envelope.WriteError(w, r, err)
		return
	}
	envelope.WriteJSON(w, http.StatusOK, PlaybookRunEnvelope{Run: playbookRunResponse(run)})
}

func (c *PlaybooksController) list(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, "GET", "/api/v1/playbook-runs")
		return
	}
	runs, err := c.Svc.List(r.Context())
	if err != nil {
		envelope.WriteError(w, r, err)
		return
	}
	out := ListPlaybookRunsResponse{Runs: make([]PlaybookRunResponse, 0, len(runs))}
	for _, run := range runs {
		out.Runs = append(out.Runs, playbookRunResponse(run))
	}
	envelope.WriteJSON(w, http.StatusOK, out)
}

func (c *PlaybooksController) next(w http.ResponseWriter, r *http.Request) {
	if c.Svc == nil {
		apispec.NotImplemented(w, r, "GET", "/api/v1/playbooks/next")
		return
	}
	dispatch, ready, err := c.Svc.NextFor(r.Context(), r.URL.Query().Get("path"))
	if err != nil {
		envelope.WriteError(w, r, err)
		return
	}
	envelope.WriteJSON(w, http.StatusOK, PlaybookNextResponse{Dispatch: playbookTasks(dispatch, nil), Ready: playbookTasks(ready, nil)})
}

func playbookTasks(tasks []playbooksvc.Task, states []playbooksvc.TaskState) []PlaybookTaskResponse {
	out := make([]PlaybookTaskResponse, 0, len(tasks)+len(states))
	for _, t := range tasks {
		out = append(out, playbookTask(playbooksvc.TaskState{Task: t, Status: playbooksvc.StatusPending}))
	}
	for _, s := range states {
		out = append(out, playbookTask(s))
	}
	return out
}

func playbookTask(s playbooksvc.TaskState) PlaybookTaskResponse {
	return PlaybookTaskResponse{ID: s.ID, Goal: s.Goal, Accept: s.Accept, Files: s.Files, Deps: s.Deps, Parallel: s.Parallel,
		HITL: s.HITL, Status: string(s.Status), Round: s.Round, Summary: s.Summary, LastError: s.LastError,
		Checkpoint: s.Checkpoint, Tokens: s.Tokens, StartedAt: s.StartedAt, FinishedAt: s.FinishedAt}
}

func playbookRunResponse(r playbooksvc.Run) PlaybookRunResponse {
	log := r.Log
	if log == nil {
		log = []string{}
	}
	return PlaybookRunResponse{ID: r.ID, Path: r.Options.Path, Dir: r.Options.Dir, Engine: r.Options.Engine, Model: r.Options.Model,
		MaxRounds: r.Options.MaxRounds, Parallel: r.Options.Parallel, Status: string(r.Status), StopReason: r.StopReason,
		BaseCheckpoint: r.BaseCheckpoint, LastCheckpoint: r.LastCheckpoint, Unsynced: r.Unsynced, Checkpoints: r.Checkpoints, Tokens: r.Tokens,
		Digest: r.Digest, Log: log, Tasks: playbookTasks(nil, r.Tasks), StartedAt: r.StartedAt, FinishedAt: r.FinishedAt}
}
