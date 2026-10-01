package playbook

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os/exec"
	"regexp"
	"runtime"
	"strings"
	"time"
	"unicode/utf16"
)

// GateResult is the outcome of one acceptance command run.
type GateResult struct {
	Passed bool
	Output string
}

// RunAccept runs the acceptance command in dir. It passes when the command
// exits 0 and its last stdout line is not `False` (PowerShell boolean
// expressions print False instead of failing). No model is involved.
func RunAccept(ctx context.Context, dir, command string, timeout time.Duration) GateResult {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := acceptCommand(ctx, command)
	cmd.Dir = dir
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	prepare(cmd)
	err := cmd.Run()
	code := 0
	if err != nil {
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			code = ee.ExitCode()
		} else {
			code = -1
			stderr.WriteString("\n" + err.Error())
		}
	}
	if ctx.Err() == context.DeadlineExceeded {
		stderr.WriteString(fmt.Sprintf("\ntimeout after %s", timeout))
	}
	out := strings.TrimSpace(stdout.String())
	lines := strings.Split(out, "\n")
	last := strings.TrimSpace(lines[len(lines)-1])
	errText := clixmlRe.ReplaceAllString(stderr.String(), "")
	return GateResult{
		Passed: code == 0 && last != "False",
		Output: strings.TrimSpace(fmt.Sprintf("exit code %d\n%s\n%s", code, out, strings.TrimSpace(errText))),
	}
}

var clixmlRe = regexp.MustCompile(`(?s)#< CLIXML.*?</Objs>`)

func acceptCommand(ctx context.Context, command string) *exec.Cmd {
	if runtime.GOOS != "windows" {
		return exec.CommandContext(ctx, "sh", "-c", command)
	}
	script := "$ErrorActionPreference='Stop'; " + command
	u := utf16.Encode([]rune(script))
	b := make([]byte, len(u)*2)
	for i, r := range u {
		b[i*2], b[i*2+1] = byte(r), byte(r>>8)
	}
	return exec.CommandContext(ctx, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-EncodedCommand", base64.StdEncoding.EncodeToString(b))
}

// Tail keeps the last n non-empty lines so fix rounds get a short error.
func Tail(text string, n int) string {
	var lines []string
	for _, l := range strings.Split(text, "\n") {
		if strings.TrimSpace(l) != "" {
			lines = append(lines, strings.TrimRight(l, "\r"))
		}
	}
	if len(lines) > n {
		cut := len(lines) - n
		lines = append([]string{fmt.Sprintf("... (%d lines cut)", cut)}, lines[cut:]...)
	}
	return strings.Join(lines, "\n")
}

// StallDetector stops a task when the gate fails with the same error twice in
// a row (OpenHands "repeated error" pattern); another round would only burn tokens.
type StallDetector struct{ last string }

var spaceRe = regexp.MustCompile(`\s+`)

// Repeated records err and reports whether it equals the previous failure.
func (d *StallDetector) Repeated(err string) bool {
	norm := strings.ToLower(strings.TrimSpace(spaceRe.ReplaceAllString(err, " ")))
	same := d.last != "" && norm == d.last
	d.last = norm
	return same
}

// git runs one git command in dir and returns trimmed stdout.
func git(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	prepare(cmd)
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("git %s: %s", strings.Join(args, " "), strings.TrimSpace(stderr.String()+" "+err.Error()))
	}
	return strings.TrimSpace(stdout.String()), nil
}

// CheckpointRef names the invisible ref kept after each integrated task.
func CheckpointRef(runID string, n int) string {
	return fmt.Sprintf("refs/orkestra/checkpoints/%s/%d", runID, n)
}
