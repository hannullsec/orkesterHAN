//go:build windows

package browserruntime

import (
	"net"

	"github.com/Microsoft/go-winio"

	"github.com/aoagents/agent-orchestrator/backend/internal/runfile"
)

func pipeNameFromRunFile(runFilePath string) string {
	return `\\.\pipe\ao-browser` + runfile.PipeSuffix(runFilePath)
}

// Listen creates the local daemon-to-Electron browser bridge listener.
func Listen(runFilePath string) (net.Listener, string, error) {
	name := pipeNameFromRunFile(runFilePath)
	ln, err := winio.ListenPipe(name, &winio.PipeConfig{
		// Protected DACL: the creating owner and LocalSystem only. This prevents
		// another local account from connecting to or squatting the runtime pipe.
		SecurityDescriptor: "D:P(A;;GA;;;SY)(A;;GA;;;OW)",
	})
	if err != nil {
		return nil, "", err
	}
	return ln, name, nil
}
