package cli

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// `ao playbook run` posts an absolute path, follows the run over HTTP and
// exits non-zero when the run stops.
func TestPlaybookRunPostsAbsolutePathAndFollowsUntilStopped(t *testing.T) {
	cfg := setConfigEnv(t)
	var posted playbookStartDTO
	var polls int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/playbook-runs":
			body, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(body, &posted)
			w.WriteHeader(http.StatusAccepted)
			_, _ = io.WriteString(w, `{"run":{"id":"pb_1","status":"running","log":[]}}`)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/playbook-runs/pb_1":
			if atomic.AddInt32(&polls, 1) == 1 {
				_, _ = io.WriteString(w, `{"run":{"id":"pb_1","status":"running","log":["T001 tur 1/3 kabul=YEŞİL"]}}`)
				return
			}
			_, _ = io.WriteString(w, `{"run":{"id":"pb_1","status":"stopped","stopReason":"T005: 3 turda kabul geçmedi","log":["T001 tur 1/3 kabul=YEŞİL","T005 tur 3/3 kabul=KIRMIZI"]}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	writeRunFileFor(t, cfg, server)
	out, _, err := executeCLI(t, Deps{ProcessAlive: func(int) bool { return true }, Sleep: func(time.Duration) {}}, "playbook", "run", "pb.md", "--model", "haiku")
	if err == nil || !strings.Contains(err.Error(), "3 turda kabul geçmedi") {
		t.Fatalf("err = %v", err)
	}
	if !filepath.IsAbs(posted.Path) || filepath.Base(posted.Path) != "pb.md" || posted.Model != "haiku" || posted.MaxRounds != 3 || posted.Parallel != 3 {
		t.Fatalf("posted = %+v", posted)
	}
	if strings.Count(out, "T001 tur 1/3") != 1 || !strings.Contains(out, "T005 tur 3/3 kabul=KIRMIZI") {
		t.Fatalf("out = %q", out)
	}
}

// `ao playbook cancel` posts to the run's cancel endpoint (orkesterHAN O6).
func TestPlaybookCancelPostsToCancelEndpoint(t *testing.T) {
	cfg := setConfigEnv(t)
	var hit int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost && r.URL.Path == "/api/v1/playbook-runs/pb_1/cancel" {
			atomic.AddInt32(&hit, 1)
			w.WriteHeader(http.StatusAccepted)
			_, _ = io.WriteString(w, `{"run":{"id":"pb_1","status":"running","log":[]}}`)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(server.Close)
	writeRunFileFor(t, cfg, server)
	out, _, err := executeCLI(t, Deps{ProcessAlive: func(int) bool { return true }}, "playbook", "cancel", "pb_1")
	if err != nil || atomic.LoadInt32(&hit) != 1 || !strings.Contains(out, "stopping playbook run pb_1") {
		t.Fatalf("err=%v hit=%d out=%q", err, hit, out)
	}
}

func TestPlaybookRunRejectsBadFlags(t *testing.T) {
	setConfigEnv(t)
	_, _, err := executeCLI(t, Deps{}, "playbook", "run", "pb.md", "--parallel", "4")
	if _, ok := err.(usageError); !ok {
		t.Fatalf("err = %T %v, want usageError", err, err)
	}
}
