//go:build windows

package playbook

import (
	"os/exec"
	"strconv"
	"strings"
)

func processAlive(pid int) bool {
	out, _ := exec.Command("tasklist", "/FI", "PID eq "+strconv.Itoa(pid), "/NH").Output()
	return strings.Contains(string(out), " "+strconv.Itoa(pid)+" ")
}

func killPID(pid int) error {
	return exec.Command("taskkill", "/F", "/PID", strconv.Itoa(pid)).Run()
}
