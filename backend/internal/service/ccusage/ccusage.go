// Package ccusage reads token usage from the ccusage CLI (Orkestra A7 panel).
//
// The binary is resolved from the npx cache so no network resolution happens
// on the request path. Sources are Claude Code plus the three fixed Codex
// slots (CODEX_HOME = ~/.codex, ~/.codex-2, ~/.codex-3). Results are cached
// for five minutes because a single ccusage run can take close to a minute.
package ccusage

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// CacheTTL is how long a finished report is served without re-running ccusage.
const CacheTTL = 5 * time.Minute

// Days is the size of the reported window, today included.
const Days = 7

const runTimeout = 3 * time.Minute

// Totals is one summed row of ccusage daily output.
type Totals struct {
	InputTokens           int64   `json:"inputTokens"`
	OutputTokens          int64   `json:"outputTokens"`
	ReasoningOutputTokens int64   `json:"reasoningOutputTokens"`
	CacheCreationTokens   int64   `json:"cacheCreationTokens"`
	CacheReadTokens       int64   `json:"cacheReadTokens"`
	TotalTokens           int64   `json:"totalTokens"`
	CostUSD               float64 `json:"costUsd"`
}

// Day is one date bucket from ccusage daily output.
type Day struct {
	Date string `json:"date"`
	Totals
}

// Source is the usage of one agent home (Claude Code or one Codex slot).
type Source struct {
	Name      string `json:"name"`
	Agent     string `json:"agent"`
	CodexHome string `json:"codexHome,omitempty"`
	Today     Totals `json:"today"`
	Last7Days Totals `json:"last7Days"`
	Daily     []Day  `json:"daily"`
	Error     string `json:"error,omitempty"`
}

// Report is the cached result served by GET /api/v1/usage/ccusage.
type Report struct {
	Available   bool      `json:"available"`
	Binary      string    `json:"binary,omitempty"`
	Error       string    `json:"error,omitempty"`
	GeneratedAt time.Time `json:"generatedAt"`
	Since       string    `json:"since"`
	Sources     []Source  `json:"sources"`
}

type sourceSpec struct {
	name, agent, codexHome string
}

// Runner executes ccusage and returns stdout. Tests replace it.
type Runner func(ctx context.Context, bin string, args []string, env []string) ([]byte, error)

// Service runs ccusage on demand and caches the report.
type Service struct {
	Home string
	// Getenv reads ORKESTRA_CODEX_SLOTS so token sources follow the slot
	// registry (review D5); nil uses os.Getenv.
	Getenv   func(string) string
	Locate   func() (string, error)
	Run      Runner
	Now      func() time.Time
	TTL      time.Duration
	mu       sync.Mutex
	cached   *Report
	inflight chan struct{}
}

// New builds a Service rooted at the current user's home directory.
func New() *Service {
	home, _ := os.UserHomeDir()
	return &Service{Home: home, Locate: LocateBinary, Run: execRunner, Now: time.Now, TTL: CacheTTL}
}

// Report returns the cached report, or runs ccusage when the cache is stale
// or refresh is set. Concurrent callers share a single run.
func (s *Service) Report(ctx context.Context, refresh bool) (Report, error) {
	for {
		s.mu.Lock()
		if !refresh && s.cached != nil && s.now().Sub(s.cached.GeneratedAt) < s.ttl() {
			r := *s.cached
			s.mu.Unlock()
			return r, nil
		}
		if wait := s.inflight; wait != nil {
			s.mu.Unlock()
			select {
			case <-wait:
				refresh = false
				continue
			case <-ctx.Done():
				return Report{}, ctx.Err()
			}
		}
		done := make(chan struct{})
		s.inflight = done
		s.mu.Unlock()

		// Detach from the request so a closed tab does not waste a finished run.
		r := s.build(context.WithoutCancel(ctx))
		s.mu.Lock()
		s.cached = &r
		s.inflight = nil
		s.mu.Unlock()
		close(done)
		return r, nil
	}
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s *Service) ttl() time.Duration {
	if s.TTL > 0 {
		return s.TTL
	}
	return CacheTTL
}

func (s *Service) sources() []sourceSpec {
	out := []sourceSpec{{name: "claude", agent: "claude"}}
	getenv := s.Getenv
	if getenv == nil {
		getenv = os.Getenv
	}
	for _, slot := range codexslots.DefaultSlots(s.Home, getenv) {
		out = append(out, sourceSpec{name: "s" + slot.ID, agent: "codex", codexHome: slot.Home})
	}
	return out
}

func (s *Service) build(ctx context.Context) Report {
	now := s.now()
	today := now.Format("2006-01-02")
	since := now.AddDate(0, 0, -(Days - 1)).Format("2006-01-02")
	report := Report{GeneratedAt: now, Since: since, Sources: []Source{}}

	bin, err := s.Locate()
	if err != nil {
		report.Error = err.Error()
		return report
	}
	report.Available = true
	report.Binary = bin

	specs := s.sources()
	report.Sources = make([]Source, len(specs))
	var wg sync.WaitGroup
	for i, spec := range specs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			report.Sources[i] = s.readSource(ctx, bin, spec, since, today)
		}()
	}
	wg.Wait()
	return report
}

func (s *Service) readSource(ctx context.Context, bin string, spec sourceSpec, since, today string) Source {
	src := Source{Name: spec.name, Agent: spec.agent, CodexHome: spec.codexHome, Daily: []Day{}}
	if spec.codexHome != "" {
		if _, err := os.Stat(spec.codexHome); err != nil {
			src.Error = "CODEX_HOME not found"
			return src
		}
	}
	env := os.Environ()
	if spec.codexHome != "" {
		env = withEnv(env, "CODEX_HOME", spec.codexHome)
	}
	args := []string{spec.agent, "daily", "--since", strings.ReplaceAll(since, "-", ""), "--offline", "--json"}
	runCtx, cancel := context.WithTimeout(ctx, runTimeout)
	defer cancel()
	out, err := s.Run(runCtx, bin, args, env)
	if err != nil {
		src.Error = err.Error()
		return src
	}
	days, err := ParseDaily(out)
	if err != nil {
		src.Error = err.Error()
		return src
	}
	src.Daily = days
	for _, d := range days {
		if d.Date < since || d.Date > today {
			continue
		}
		src.Last7Days.add(d.Totals)
		if d.Date == today {
			src.Today.add(d.Totals)
		}
	}
	return src
}

func (t *Totals) add(o Totals) {
	t.InputTokens += o.InputTokens
	t.OutputTokens += o.OutputTokens
	t.ReasoningOutputTokens += o.ReasoningOutputTokens
	t.CacheCreationTokens += o.CacheCreationTokens
	t.CacheReadTokens += o.CacheReadTokens
	t.TotalTokens += o.TotalTokens
	t.CostUSD += o.CostUSD
}

type rawDay struct {
	Date                  string   `json:"date"`
	InputTokens           int64    `json:"inputTokens"`
	OutputTokens          int64    `json:"outputTokens"`
	ReasoningOutputTokens int64    `json:"reasoningOutputTokens"`
	CacheCreationTokens   int64    `json:"cacheCreationTokens"`
	CacheReadTokens       int64    `json:"cacheReadTokens"`
	TotalTokens           int64    `json:"totalTokens"`
	TotalCost             *float64 `json:"totalCost"`
	CostUSD               *float64 `json:"costUSD"`
}

// ParseDaily decodes `ccusage <agent> daily --json`. Claude rows carry
// totalCost, Codex rows carry costUSD; both land in CostUSD. Empty output
// (no usage in range) is not an error.
func ParseDaily(out []byte) ([]Day, error) {
	out = bytes.TrimSpace(out)
	if len(out) == 0 {
		return []Day{}, nil
	}
	var doc struct {
		Daily []rawDay `json:"daily"`
	}
	if err := json.Unmarshal(out, &doc); err != nil {
		return nil, fmt.Errorf("parse ccusage json: %w", err)
	}
	days := make([]Day, 0, len(doc.Daily))
	for _, r := range doc.Daily {
		d := Day{Date: r.Date, Totals: Totals{
			InputTokens: r.InputTokens, OutputTokens: r.OutputTokens,
			ReasoningOutputTokens: r.ReasoningOutputTokens, CacheCreationTokens: r.CacheCreationTokens,
			CacheReadTokens: r.CacheReadTokens, TotalTokens: r.TotalTokens,
		}}
		if r.TotalCost != nil {
			d.CostUSD = *r.TotalCost
		} else if r.CostUSD != nil {
			d.CostUSD = *r.CostUSD
		}
		days = append(days, d)
	}
	sort.Slice(days, func(i, j int) bool { return days[i].Date < days[j].Date })
	return days, nil
}

// LocateBinary finds the native ccusage binary. ORKESTRA_CCUSAGE_BIN wins;
// otherwise the newest platform binary under the npm npx cache is used.
func LocateBinary() (string, error) {
	if p := strings.TrimSpace(os.Getenv("ORKESTRA_CCUSAGE_BIN")); p != "" {
		if _, err := os.Stat(p); err != nil {
			return "", fmt.Errorf("ORKESTRA_CCUSAGE_BIN: %w", err)
		}
		return p, nil
	}
	return findInNpxCache(npxCacheRoots())
}

func npxCacheRoots() []string {
	var roots []string
	if v := os.Getenv("npm_config_cache"); v != "" {
		roots = append(roots, filepath.Join(v, "_npx"))
	}
	if runtime.GOOS == "windows" {
		if v := os.Getenv("LOCALAPPDATA"); v != "" {
			roots = append(roots, filepath.Join(v, "npm-cache", "_npx"))
		}
	}
	if home, err := os.UserHomeDir(); err == nil {
		roots = append(roots, filepath.Join(home, ".npm", "_npx"))
	}
	return roots
}

func binaryName() string {
	if runtime.GOOS == "windows" {
		return "ccusage.exe"
	}
	return "ccusage"
}

func findInNpxCache(roots []string) (string, error) {
	var best string
	var bestTime time.Time
	for _, root := range roots {
		pattern := filepath.Join(root, "*", "node_modules", "@ccusage", "ccusage-*", "bin", binaryName())
		matches, _ := filepath.Glob(pattern)
		for _, m := range matches {
			info, err := os.Stat(m)
			if err != nil || info.IsDir() {
				continue
			}
			if best == "" || info.ModTime().After(bestTime) {
				best, bestTime = m, info.ModTime()
			}
		}
	}
	if best == "" {
		return "", errors.New("ccusage binary not found in npx cache; run `npx ccusage@latest --help` once")
	}
	return best, nil
}

func withEnv(env []string, key, value string) []string {
	out := make([]string, 0, len(env)+1)
	for _, kv := range env {
		if k, _, ok := strings.Cut(kv, "="); ok && strings.EqualFold(k, key) {
			continue
		}
		out = append(out, kv)
	}
	return append(out, key+"="+value)
}

func execRunner(ctx context.Context, bin string, args []string, env []string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Env = env
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	hideWindow(cmd)
	out, err := cmd.Output()
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if len(msg) > 300 {
			msg = msg[:300]
		}
		if msg != "" {
			return nil, fmt.Errorf("ccusage: %w: %s", err, msg)
		}
		return nil, fmt.Errorf("ccusage: %w", err)
	}
	return out, nil
}
