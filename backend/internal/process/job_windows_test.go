//go:build windows

package process

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

const jobHelperEnv = "ORKESTRA_JOB_HELPER"

// TestJobHelperParent is not a real test: run as a child of
// TestKillWithParentKillsChildWhenParentIsKilled it plays the daemon.
func TestJobHelperParent(t *testing.T) {
	if os.Getenv(jobHelperEnv) != "1" {
		t.Skip("helper process only")
	}
	cmd := Command("ping", "-n", "120", "127.0.0.1")
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	if _, err := KillWithParent(cmd); err != nil {
		t.Fatal(err)
	}
	fmt.Printf("CHILD %d\n", cmd.Process.Pid)
	time.Sleep(2 * time.Minute)
}

// O7: a force-killed daemon must not leave whisper-server behind.
func TestKillWithParentKillsChildWhenParentIsKilled(t *testing.T) {
	parent := exec.Command(os.Args[0], "-test.run=^TestJobHelperParent$", "-test.v")
	parent.Env = append(os.Environ(), jobHelperEnv+"=1")
	out, err := parent.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := parent.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = parent.Process.Kill(); _ = parent.Wait() }()

	childPid := 0
	scanner := bufio.NewScanner(out)
	for scanner.Scan() {
		if pid, ok := strings.CutPrefix(strings.TrimSpace(scanner.Text()), "CHILD "); ok {
			childPid, _ = strconv.Atoi(pid)
			break
		}
	}
	if childPid == 0 {
		t.Fatal("helper did not report its child")
	}
	child, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(childPid))
	if err != nil {
		t.Fatalf("open child: %v", err)
	}
	defer windows.CloseHandle(child)

	if err := parent.Process.Kill(); err != nil { // TerminateProcess, like Stop-Process -Force
		t.Fatal(err)
	}
	event, err := windows.WaitForSingleObject(child, 10_000)
	if err != nil || event != windows.WAIT_OBJECT_0 {
		_ = exec.Command("taskkill", "/F", "/PID", strconv.Itoa(childPid)).Run()
		t.Fatalf("child %d still running after parent was killed (wait=%#x err=%v)", childPid, event, err)
	}
}
