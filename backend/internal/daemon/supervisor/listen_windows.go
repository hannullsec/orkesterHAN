//go:build windows

package supervisor

import (
	"net"

	"github.com/Microsoft/go-winio"

	"github.com/aoagents/agent-orchestrator/backend/internal/runfile"
)

// pipeNameFromRunFile derives a per-instance named-pipe path from the
// run-file's parent directory, mirroring the Unix supervise.sock placement.
// ~/.ao/running.json  → \\.\pipe\ao-supervise          (default, backward-compatible)
// ~/.ao/dev/running.json → \\.\pipe\ao-supervise-dev   (dev isolation)
// ~/.orkestra/dev/running.json → \\.\pipe\ao-supervise--orkestra-dev (runfile.PipeSuffix)
func pipeNameFromRunFile(runFilePath string) string {
	return `\\.\pipe\ao-supervise` + runfile.PipeSuffix(runFilePath)
}

// Listen creates a Windows named pipe listener for the supervisor watchdog.
// The pipe name is derived from runFilePath so dev and installed-app instances
// use separate pipes and cannot collide.
func Listen(runFilePath string) (net.Listener, string, error) {
	name := pipeNameFromRunFile(runFilePath)
	ln, err := winio.ListenPipe(name, nil)
	if err != nil {
		return nil, "", err
	}
	return ln, name, nil
}
