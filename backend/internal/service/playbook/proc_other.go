//go:build !windows

package playbook

import (
	"os"
	"os/exec"
	"syscall"
)

// hideWindow puts the child in its own process group so killTree can end the
// whole tree; there is no console window to hide.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

// killTree ends p's process group, taking its descendants with it.
func killTree(p *os.Process) error {
	if err := syscall.Kill(-p.Pid, syscall.SIGKILL); err != nil {
		return p.Kill()
	}
	return nil
}
