package daemon

import (
	"path/filepath"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/config"
)

func TestOrkestraHomeForHeadlessAndDesktopLaunch(t *testing.T) {
	home := filepath.Join("C:", "Users", "me", ".orkestra")
	data := filepath.Join(home, "data")
	if got := orkestraHome(config.Config{StateDir: home, DataDir: data}); got != home {
		t.Fatalf("headless = %q, want %q", got, home)
	}
	if got := orkestraHome(config.Config{StateDir: data, DataDir: data}); got != home {
		t.Fatalf("desktop (AO_DATA_DIR set) = %q, want %q", got, home)
	}
	custom := filepath.Join("D:", "ork-test")
	if got := orkestraHome(config.Config{StateDir: custom, DataDir: custom}); got != custom {
		t.Fatalf("custom data dir = %q, want unchanged %q", got, custom)
	}
}
