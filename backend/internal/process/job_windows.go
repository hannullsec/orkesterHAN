//go:build windows

package process

import (
	"fmt"
	"os/exec"
	"unsafe"

	"golang.org/x/sys/windows"
)

// KillWithParent (Orkestra) puts a started child into a Windows job object
// with JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE. The daemon holds the only job
// handle, so when the daemon dies for any reason (even TerminateProcess /
// Stop-Process -Force) the OS closes it and kills the child: no orphan
// whisper-server keeping GPU memory. Call release only after the child has
// exited; releasing earlier kills it.
func KillWithParent(cmd *exec.Cmd) (release func(), err error) {
	if cmd.Process == nil {
		return func() {}, fmt.Errorf("process: KillWithParent before Start")
	}
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return func() {}, fmt.Errorf("process: create job object: %w", err)
	}
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
	info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
		_ = windows.CloseHandle(job)
		return func() {}, fmt.Errorf("process: set job limits: %w", err)
	}
	child, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid))
	if err != nil {
		_ = windows.CloseHandle(job)
		return func() {}, fmt.Errorf("process: open child: %w", err)
	}
	defer windows.CloseHandle(child)
	if err := windows.AssignProcessToJobObject(job, child); err != nil {
		_ = windows.CloseHandle(job)
		return func() {}, fmt.Errorf("process: assign job: %w", err)
	}
	return func() { _ = windows.CloseHandle(job) }, nil
}
