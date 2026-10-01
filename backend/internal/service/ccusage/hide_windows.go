//go:build windows

package ccusage

import (
	"os/exec"
	"syscall"
)

// hideWindow keeps the console-less daemon from flashing a window per run.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
}
