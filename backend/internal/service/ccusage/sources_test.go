package ccusage

import (
	"path/filepath"
	"testing"
)

// D5: token sources follow ORKESTRA_CODEX_SLOTS like the slot registry does.
func TestSourcesFollowCodexSlotsEnv(t *testing.T) {
	s := &Service{Home: "/h", Getenv: func(k string) string {
		if k == "ORKESTRA_CODEX_SLOTS" {
			return "1=D:/codex-a,4=D:/codex-b"
		}
		return ""
	}}
	got := s.sources()
	if len(got) != 3 || got[1].name != "s1" || got[1].codexHome != filepath.Clean("D:/codex-a") || got[2].name != "s4" || got[2].codexHome != filepath.Clean("D:/codex-b") {
		t.Fatalf("sources = %+v", got)
	}
	def := (&Service{Home: "/h", Getenv: func(string) string { return "" }}).sources()
	if len(def) != 4 || def[3].codexHome != filepath.Join("/h", ".codex-3") {
		t.Fatalf("default sources = %+v", def)
	}
}
