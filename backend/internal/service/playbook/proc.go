package playbook

import (
	"os/exec"
	"time"
)

// waitDelay bounds how long Wait keeps reading pipes after cancellation, in
// case a grandchild escaped killTree and still holds stdout.
const waitDelay = 5 * time.Second

// prepare configures a child so context cancellation (round/gate timeout, run
// cancel, daemon stop) kills its whole process tree and Run returns promptly.
func prepare(cmd *exec.Cmd) {
	hideWindow(cmd)
	cmd.Cancel = func() error { return killTree(cmd.Process) }
	cmd.WaitDelay = waitDelay
}
