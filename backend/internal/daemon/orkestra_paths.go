package daemon

// Orkestra: resolve the Orkestra home (~/.orkestra) for files that live next
// to the data dir rather than inside it (voice binaries and models, A9).

import (
	"path/filepath"
	"strings"

	"github.com/aoagents/agent-orchestrator/backend/internal/config"
)

// orkestraHome is ~/.orkestra both for a headless daemon (StateDir=~/.orkestra)
// and for the desktop app, which passes AO_DATA_DIR=~/.orkestra/data and so
// makes StateDir the data dir itself.
func orkestraHome(cfg config.Config) string {
	if strings.EqualFold(filepath.Base(cfg.DataDir), "data") && filepath.Clean(cfg.StateDir) == filepath.Clean(cfg.DataDir) {
		return filepath.Dir(cfg.DataDir)
	}
	return cfg.StateDir
}
