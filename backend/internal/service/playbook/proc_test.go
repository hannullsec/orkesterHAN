package playbook

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Y2: a gate timeout must end the acceptance command's whole tree. Before the
// fix only the shell died; the grandchild kept the stdout pipe and Run waited
// for it to exit on its own.
func TestRunAcceptTimeoutKillsProcessTree(t *testing.T) {
	dir := t.TempDir()
	cmd := `sleep 60 & echo $! > pid.txt; wait`
	if runtime.GOOS == "windows" {
		cmd = `$p = Start-Process ping -ArgumentList '-n','60','127.0.0.1' -NoNewWindow -PassThru; $p.Id | Out-File -Encoding ascii pid.txt; $p.WaitForExit()`
	}
	start := time.Now()
	res := RunAccept(context.Background(), dir, cmd, 3*time.Second)
	elapsed := time.Since(start)
	if res.Passed {
		t.Fatalf("timed-out gate passed: %s", res.Output)
	}
	if !strings.Contains(res.Output, "timeout after") {
		t.Fatalf("output lacks timeout: %s", res.Output)
	}
	if elapsed > 3*time.Second+waitDelay {
		t.Fatalf("RunAccept took %s; the tree was not killed", elapsed)
	}
	b, err := os.ReadFile(filepath.Join(dir, "pid.txt"))
	if err != nil {
		t.Fatalf("grandchild pid not written: %v (%s)", err, res.Output)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(b)))
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for processAlive(pid) {
		if time.Now().After(deadline) {
			_ = killPID(pid)
			t.Fatalf("grandchild %d still alive after gate timeout", pid)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// Worker rounds use the same cancellation: cancelling the round's context
// returns promptly even though the child spawned a long-lived grandchild.
func TestWorkerRunCancelKillsProcessTree(t *testing.T) {
	name, args := "sh", []string{"-c", "sleep 60 & wait"}
	if runtime.GOOS == "windows" {
		name, args = "cmd", []string{"/c", "ping -n 60 127.0.0.1 >nul"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	start := time.Now()
	_, _, err := ExecWorker{}.run(ctx, RoundRequest{Dir: t.TempDir()}, name, args, "", nil)
	if err == nil {
		t.Fatal("cancelled round returned no error")
	}
	// Well under waitDelay: the tree was killed, not merely abandoned by WaitDelay.
	if elapsed := time.Since(start); elapsed > 2*time.Second+3*time.Second {
		t.Fatalf("round took %s after cancel", elapsed)
	}
}
