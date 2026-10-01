//go:build windows

package playbook

import (
	"os"
	"os/exec"
	"strconv"
	"syscall"
)

// hideWindow keeps child consoles from flashing when the daemon runs headless.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
}

// killTree ends p and every descendant. Killing only p leaves codex.cmd's node
// child (or an acceptance command's test runner) alive and holding the pipes.
func killTree(p *os.Process) error {
	kill := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(p.Pid))
	hideWindow(kill)
	if err := kill.Run(); err != nil {
		return p.Kill()
	}
	return nil
}
