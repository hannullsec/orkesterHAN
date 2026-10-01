package ccusage

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const claudeJSON = `{"daily":[
 {"date":"2026-09-28","inputTokens":3,"outputTokens":10,"cacheCreationTokens":5,"cacheReadTokens":7,"totalTokens":25,"totalCost":1.5},
 {"date":"2026-09-30","inputTokens":1,"outputTokens":2,"cacheCreationTokens":3,"cacheReadTokens":4,"totalTokens":10,"totalCost":0.25},
 {"date":"2026-09-20","inputTokens":100,"outputTokens":100,"totalTokens":200,"totalCost":9}
]}`

const codexJSON = `{"daily":[
 {"date":"2026-09-30","inputTokens":161146,"outputTokens":13020,"reasoningOutputTokens":6067,"cacheCreationTokens":0,"cacheReadTokens":1689728,"totalTokens":1863894,"costUSD":2.87}
],"totals":{}}`

func TestParseDailyCostFields(t *testing.T) {
	days, err := ParseDaily([]byte(codexJSON))
	if err != nil || len(days) != 1 {
		t.Fatalf("days=%v err=%v", days, err)
	}
	if days[0].CostUSD != 2.87 || days[0].ReasoningOutputTokens != 6067 || days[0].TotalTokens != 1863894 {
		t.Fatalf("codex row = %+v", days[0])
	}
	days, err = ParseDaily([]byte(claudeJSON))
	if err != nil || len(days) != 3 || days[0].Date != "2026-09-20" || days[2].CostUSD != 0.25 {
		t.Fatalf("claude rows = %+v err=%v", days, err)
	}
	if days, err := ParseDaily([]byte("  \n")); err != nil || len(days) != 0 {
		t.Fatalf("empty output: %v %v", days, err)
	}
	if _, err := ParseDaily([]byte("nope")); err == nil {
		t.Fatal("want parse error")
	}
}

func newTestService(t *testing.T, calls *int32) *Service {
	home := t.TempDir()
	for _, d := range []string{".codex", ".codex-2"} { // .codex-3 intentionally missing
		if err := os.Mkdir(filepath.Join(home, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Date(2026, 9, 30, 12, 0, 0, 0, time.Local)
	return &Service{
		Home:   home,
		Locate: func() (string, error) { return "ccusage", nil },
		Now:    func() time.Time { return now },
		Run: func(_ context.Context, _ string, args []string, env []string) ([]byte, error) {
			atomic.AddInt32(calls, 1)
			if args[0] == "claude" {
				return []byte(claudeJSON), nil
			}
			var codexHome string
			for _, kv := range env {
				if strings.HasPrefix(kv, "CODEX_HOME=") {
					codexHome = strings.TrimPrefix(kv, "CODEX_HOME=")
				}
			}
			if strings.HasSuffix(codexHome, ".codex-2") {
				return nil, errors.New("boom")
			}
			if args[2] != "--since" || args[3] != "20260924" || args[4] != "--offline" || args[5] != "--json" {
				t.Errorf("args = %v", args)
			}
			return []byte(codexJSON), nil
		},
	}
}

func TestReportAggregatesAndCaches(t *testing.T) {
	var calls int32
	s := newTestService(t, &calls)
	r, err := s.Report(context.Background(), false)
	if err != nil || !r.Available || len(r.Sources) != 4 {
		t.Fatalf("report = %+v err=%v", r, err)
	}
	claude := r.Sources[0]
	if claude.Today.TotalTokens != 10 || claude.Last7Days.TotalTokens != 35 || claude.Last7Days.CostUSD != 1.75 {
		t.Fatalf("claude = %+v", claude)
	}
	if s1 := r.Sources[1]; s1.Error != "" || s1.Today.TotalTokens != 1863894 {
		t.Fatalf("s1 = %+v", s1)
	}
	if s2 := r.Sources[2]; s2.Error == "" {
		t.Fatalf("s2 should carry run error: %+v", s2)
	}
	if s3 := r.Sources[3]; s3.Error != "CODEX_HOME not found" {
		t.Fatalf("s3 = %+v", s3)
	}
	if calls != 3 {
		t.Fatalf("calls = %d, want 3 (missing slot skipped)", calls)
	}
	if _, err := s.Report(context.Background(), false); err != nil || calls != 3 {
		t.Fatalf("cached call re-ran ccusage: calls=%d", calls)
	}
	if _, err := s.Report(context.Background(), true); err != nil || calls != 6 {
		t.Fatalf("refresh did not re-run: calls=%d", calls)
	}
}

func TestReportUnavailableBinary(t *testing.T) {
	var calls int32
	s := newTestService(t, &calls)
	s.Locate = func() (string, error) { return "", errors.New("not found") }
	r, err := s.Report(context.Background(), false)
	if err != nil || r.Available || r.Error == "" || calls != 0 {
		t.Fatalf("report = %+v err=%v calls=%d", r, err, calls)
	}
}

func TestFindInNpxCachePicksNewest(t *testing.T) {
	root := t.TempDir()
	mk := func(hash string, age time.Duration) string {
		dir := filepath.Join(root, hash, "node_modules", "@ccusage", "ccusage-plat", "bin")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		p := filepath.Join(dir, binaryName())
		if err := os.WriteFile(p, nil, 0o755); err != nil {
			t.Fatal(err)
		}
		ts := time.Now().Add(-age)
		_ = os.Chtimes(p, ts, ts)
		return p
	}
	mk("old", 48*time.Hour)
	want := mk("new", time.Hour)
	got, err := findInNpxCache([]string{filepath.Join(t.TempDir(), "missing"), root})
	if err != nil || got != want {
		t.Fatalf("got %q err=%v want %q", got, err, want)
	}
	if _, err := findInNpxCache([]string{t.TempDir()}); err == nil {
		t.Fatal("want not found")
	}
}
