//go:build !windows

package playbook

import "syscall"

func processAlive(pid int) bool { return syscall.Kill(pid, 0) == nil }

func killPID(pid int) error { return syscall.Kill(pid, syscall.SIGKILL) }
