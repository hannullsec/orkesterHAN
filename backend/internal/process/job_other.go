//go:build !windows

package process

import "os/exec"

// KillWithParent is a no-op off Windows.
// ORKESTRA-TODO: Linux Pdeathsig if Orkestra ships there.
func KillWithParent(_ *exec.Cmd) (release func(), err error) { return func() {}, nil }
