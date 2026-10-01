package codexappserver

import (
	"fmt"
	"os"
	"strings"

	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

// checkCodexHome turns a CODEX_HOME that points nowhere into a clear error
// before app-server starts; otherwise Codex exits during the handshake and the
// user only sees "chat driver incompatible: app-server connection closed"
// (Orkestra D3).
func checkCodexHome(env map[string]string) error {
	home := strings.TrimSpace(env["CODEX_HOME"])
	if home == "" {
		return nil
	}
	info, err := os.Stat(home)
	if err == nil && info.IsDir() {
		return nil
	}
	return fmt.Errorf("%w: CODEX_HOME dizini bulunamadı: %s — projenin ortamındaki CODEX_HOME'u düzeltin ya da kaldırın (Codex hesabı için --slot kullanın)",
		ports.ErrChatDriverUnavailable, home)
}
