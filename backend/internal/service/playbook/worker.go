package playbook

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// RoundRequest is one worker turn for one task.
type RoundRequest struct {
	Task      Task
	Round     int
	MaxRounds int
	Dir       string // the task's isolated worktree
	// FixError is the shortened gate output of the previous round; empty on round 1.
	FixError string
	// WorkerRef is what the previous round returned, so a fix round goes back
	// to the same worker (for example a resumable agent session id).
	WorkerRef string
	LogPrefix string
}

// RoundResult is the worker's claim; the gate, not this, decides success.
type RoundResult struct {
	Summary   string
	Tokens    int64
	WorkerRef string
}

// Worker performs one round of a task in its worktree and returns when the
// worker says it is done.
type Worker interface {
	Round(context.Context, RoundRequest) (RoundResult, error)
}

const briefTemplate = `# Brief — {{ID}} (tur {{ROUND}}/{{MAX}})

Temiz oturumdasın; geçmiş yok. Bu brief genel talimatları ezer. **Yalnız bunu yap.**

## Hedef
{{GOAL}}

## Çalışma dizini
` + "`{{DIR}}`" + ` — yalnız bunun içinde çalış. İlgili dosyalar: {{FILES}}

## Kabul komutu (işi bitirince orkestratör kendisi koşar)
` + "```\n{{ACCEPT}}\n```" + `
Çıkış kodu 0 ve son satır ` + "`False`" + ` değilse geçer.

## Önceki turun hatası
{{ERROR}}

## Sınırlar
- Kapsam dışı dosyaya dokunma, yeniden düzenleme yapma, bağımlılık kurma.
- git commit/push/reset yapma; checkpoint'i orkestratör alır.
- Soru sorma; yapamıyorsan ` + "`\"durum\":\"yapamadim\"`" + ` de ve sebebi yaz.

## Çıktı
Son mesajın **yalnızca** şu JSON olsun, başka metin yok:
{"durum":"bitti|yapamadim","dosyalar":["degisen/dosya"],"ozet":"ilk satır sonuç; çok adımlıysa adım n/m; biten iş somut (dosya/komut); giriş-kapanış özeti yok; en fazla 5 satır"}
`

const fixTemplate = `Kabul komutu kırmızı döndü (tur {{ROUND}}/{{MAX}}). Kısaltılmış çıktı:
` + "```\n{{ERROR}}\n```" + `
Aynı hedefi, aynı sınırlarla düzelt. Son mesajın yalnızca şu JSON olsun:
{"durum":"bitti|yapamadim","dosyalar":["degisen/dosya"],"ozet":"ilk satır sonuç; çok adımlıysa adım n/m; biten iş somut (dosya/komut); giriş-kapanış özeti yok; en fazla 5 satır"}
`

const workerSystemPrompt = `Sen geçmişsiz başlayan bir kod işçisisin. Kullanıcı mesajındaki brief'i uygula.
- Yalnız brief'teki çalışma dizininde ve kapsamda çalış; Read/Edit/Write araçlarını kullan.
- Gereksiz dosya okuma, açıklama ya da ek iş yapma; en az adımla bitir.
- Son mesajın yalnızca brief'te istenen JSON olsun, başka metin yok.`

const summarySchema = `{"type":"object","additionalProperties":false,"required":["durum","dosyalar","ozet"],"properties":{"durum":{"type":"string","enum":["bitti","yapamadim"]},"dosyalar":{"type":"array","items":{"type":"string"}},"ozet":{"type":"string"}}}`

// Brief renders the self-contained task brief (Roo's handoff rules: full
// context in the message, narrow scope, short structured return).
func Brief(req RoundRequest) string {
	errText := "Yok (ilk tur)."
	if req.FixError != "" {
		errText = "Kabul komutu kırmızı döndü. Kısaltılmış çıktı:\n```\n" + req.FixError + "\n```"
	}
	files := req.Task.Files
	if files == "" {
		files = "(belirtilmedi)"
	}
	return strings.NewReplacer("{{ID}}", req.Task.ID, "{{ROUND}}", fmt.Sprint(req.Round), "{{MAX}}", fmt.Sprint(req.MaxRounds),
		"{{GOAL}}", req.Task.Goal, "{{DIR}}", req.Dir, "{{FILES}}", files, "{{ACCEPT}}", req.Task.Accept, "{{ERROR}}", errText).Replace(briefTemplate)
}

func fixMessage(req RoundRequest) string {
	return strings.NewReplacer("{{ROUND}}", fmt.Sprint(req.Round), "{{MAX}}", fmt.Sprint(req.MaxRounds), "{{ERROR}}", req.FixError).Replace(fixTemplate)
}

var summaryRe = regexp.MustCompile(`\{[^{}]*"durum"[^{}]*(\[[^\]]*\][^{}]*)?\}`)

// Summarize extracts the worker's JSON summary as one line, or the raw head.
func Summarize(text string) string {
	if all := summaryRe.FindAllString(text, -1); len(all) > 0 {
		var s struct {
			Durum string `json:"durum"`
			Ozet  string `json:"ozet"`
		}
		if json.Unmarshal([]byte(all[len(all)-1]), &s) == nil {
			return s.Durum + ": " + strings.SplitN(s.Ozet, "\n", 2)[0]
		}
	}
	text = strings.TrimSpace(spaceRe.ReplaceAllString(text, " "))
	if r := []rune(text); len(r) > 160 {
		text = string(r[:160]) + "..."
	}
	return "ham: " + text
}

// ExecWorker runs a headless agent CLI per round: `claude -p` or `codex exec`.
// Claude fix rounds resume the same agent session with only the gate error.
type ExecWorker struct {
	Engine    string // "claude" (default) or "codex"
	Model     string
	CodexHome string // CODEX_HOME slot for codex; empty inherits the daemon env
	// PickCodexHome (A6) chooses the slot for each codex round when CodexHome is
	// empty; it waits while every slot is out of quota.
	PickCodexHome func(context.Context) (string, error)
	// ReportCodexError (Orkestra) tells the slot registry that a codex round on
	// home failed with a provider error; it returns the recorded exhaustion
	// reason ("credits", "quota") or "" when the error is unrelated.
	ReportCodexError func(home, message string) string
	Timeout          time.Duration
	LogDir           string
	// Full loads the user's MCP servers, settings and skills; default is light.
	Full bool
}

// Round implements Worker.
func (w ExecWorker) Round(ctx context.Context, req RoundRequest) (RoundResult, error) {
	timeout := w.Timeout
	if timeout <= 0 {
		timeout = 20 * time.Minute
	}
	if w.Engine == "codex" && w.CodexHome == "" && w.PickCodexHome != nil {
		// A slot whose provider rejects the turn (out of credits, 402, 429) is
		// reported and skipped; the round moves to the next pick.
		var lastErr error
		for attempt := 0; attempt < 3; attempt++ {
			home, err := w.PickCodexHome(ctx) // before the round timeout: a quota wait is not work time
			if err != nil {
				return RoundResult{}, fmt.Errorf("codex slot: %w", err)
			}
			slotWorker := w
			slotWorker.CodexHome = home
			res, err := slotWorker.timedRound(ctx, req, timeout)
			var pe *codexProviderError
			if !errors.As(err, &pe) || w.ReportCodexError == nil || w.ReportCodexError(home, pe.message) == "" {
				return res, err
			}
			lastErr = err
		}
		return RoundResult{}, lastErr
	}
	return w.timedRound(ctx, req, timeout)
}

func (w ExecWorker) timedRound(ctx context.Context, req RoundRequest, timeout time.Duration) (RoundResult, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	if w.Engine == "codex" {
		return w.codex(ctx, req)
	}
	return w.claude(ctx, req)
}

// codexProviderError is a codex round that produced no answer because the
// provider rejected the account (credits, entitlement or quota).
type codexProviderError struct{ message string }

func (e *codexProviderError) Error() string { return "codex provider: " + e.message }

var codexErrorLineRe = regexp.MustCompile(`"message"\s*:\s*"([^"]+)"`)

// codexFailureText extracts the provider error lines of a failed codex exec run.
func codexFailureText(out, errOut string) string {
	var parts []string
	for _, line := range strings.Split(out, "\n") {
		if strings.Contains(line, `"error"`) || strings.Contains(line, `"turn.failed"`) {
			for _, m := range codexErrorLineRe.FindAllStringSubmatch(line, -1) {
				parts = append(parts, m[1])
			}
		}
	}
	parts = append(parts, Tail(errOut, 5))
	return strings.TrimSpace(strings.Join(parts, "\n"))
}

func (w ExecWorker) claude(ctx context.Context, req RoundRequest) (RoundResult, error) {
	prompt := Brief(req)
	args := []string{"-p", "--output-format", "json", "--permission-mode", "acceptEdits"}
	if req.WorkerRef != "" && req.FixError != "" {
		args = append(args, "--resume", req.WorkerRef)
		prompt = fixMessage(req)
	}
	if w.Full {
		args = append(args, "--allowedTools", "Read,Edit,Write,Glob,Grep")
	} else {
		// Cut the clean session's fixed load: no MCP, no user settings/hooks/CLAUDE.md,
		// no skills, a short system prompt and three tools. --bare would skip OAuth (Max).
		args = append(args, "--tools", "Read,Edit,Write", "--strict-mcp-config", "--setting-sources", "project",
			"--disable-slash-commands", "--exclude-dynamic-system-prompt-sections", "--system-prompt", workerSystemPrompt)
	}
	if w.Model != "" {
		args = append(args, "--model", w.Model)
	}
	out, errOut, runErr := w.run(ctx, req, "claude", args, prompt, nil)
	var parsed struct {
		Result    string `json:"result"`
		SessionID string `json:"session_id"`
		Usage     struct {
			In          int64 `json:"input_tokens"`
			Out         int64 `json:"output_tokens"`
			CacheCreate int64 `json:"cache_creation_input_tokens"`
			CacheRead   int64 `json:"cache_read_input_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		if runErr != nil {
			return RoundResult{}, fmt.Errorf("claude: %w: %s", runErr, Tail(errOut, 5))
		}
		return RoundResult{Summary: Summarize(out)}, nil
	}
	u := parsed.Usage
	return RoundResult{
		Summary:   Summarize(parsed.Result),
		Tokens:    u.In + u.Out + u.CacheCreate + u.CacheRead,
		WorkerRef: parsed.SessionID,
	}, nil
}

var usageRe = regexp.MustCompile(`"usage":\{[^}]*\}`)

func (w ExecWorker) codex(ctx context.Context, req RoundRequest) (RoundResult, error) {
	schema := filepath.Join(w.LogDir, "ozet-schema.json")
	if err := os.WriteFile(schema, []byte(summarySchema), 0o644); err != nil {
		return RoundResult{}, err
	}
	last := req.LogPrefix + ".son.txt"
	args := []string{"exec", "--skip-git-repo-check", "-s", "workspace-write", "-C", req.Dir, "--json",
		"--output-schema", schema, "-o", last}
	if !w.Full {
		// No user config (MCP, profiles) and no session on disk; the .rules brake still applies.
		args = append(args, "--ignore-user-config", "--ephemeral", "-c", "model_reasoning_effort=low")
		// Orkestra: --ignore-user-config also drops [windows] sandbox, and without it
		// codex on Windows runs workspace-write as read-only ("salt okunur").
		args = append(args, codexWindowsSandboxArgs(runtime.GOOS, w.CodexHome, os.Getenv)...)
	}
	if w.Model != "" {
		args = append(args, "-m", w.Model)
	}
	args = append(args, "-")
	var env []string
	if w.CodexHome != "" {
		env = []string{"CODEX_HOME=" + w.CodexHome}
	}
	out, errOut, runErr := w.run(ctx, req, "codex", args, Brief(req), env)
	msg, _ := os.ReadFile(last)
	if len(bytes.TrimSpace(msg)) == 0 {
		if text := codexFailureText(out, errOut); codexslots.ClassifyProviderError(text) != "" {
			return RoundResult{}, &codexProviderError{message: Tail(text, 3)}
		}
	}
	if runErr != nil && len(msg) == 0 {
		return RoundResult{}, fmt.Errorf("codex: %w: %s", runErr, Tail(errOut, 5))
	}
	var tokens int64
	for _, m := range usageRe.FindAllString(out, -1) {
		var u struct {
			Usage struct {
				In  int64 `json:"input_tokens"`
				Out int64 `json:"output_tokens"`
			} `json:"usage"`
		}
		if json.Unmarshal([]byte("{"+m+"}"), &u) == nil {
			tokens += u.Usage.In + u.Usage.Out
		}
	}
	return RoundResult{Summary: Summarize(string(msg)), Tokens: tokens}, nil
}

func (w ExecWorker) run(ctx context.Context, req RoundRequest, name string, args []string, stdin string, env []string) (string, string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = req.Dir
	cmd.Stdin = strings.NewReader(stdin)
	if len(env) > 0 {
		cmd.Env = append(os.Environ(), env...)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	prepare(cmd)
	err := cmd.Run()
	if ctx.Err() != nil && !errors.Is(err, ctx.Err()) {
		err = errors.Join(err, ctx.Err())
	}
	if req.LogPrefix != "" {
		_ = os.WriteFile(req.LogPrefix+".brief.md", []byte(stdin), 0o644)
		_ = os.WriteFile(req.LogPrefix+".out.txt", []byte(stdout.String()+"\n--- stderr ---\n"+stderr.String()), 0o644)
	}
	return stdout.String(), stderr.String(), err
}
