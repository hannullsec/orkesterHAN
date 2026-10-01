package runfile

import (
	"path/filepath"
	"regexp"
	"strings"
)

var unsafePipeChars = regexp.MustCompile(`[^a-zA-Z0-9\-]`)

// PipeSuffix derives the per-instance suffix for Windows named pipes
// ("ao-supervise"+suffix, "ao-browser"+suffix) from the run-file location, so
// separate state roots never share a pipe. Kept in one place because the
// Electron supervisor computes the same name (frontend supervisor-pipe.ts).
//
//	~/.ao/running.json            → ""                (installed AO, unchanged)
//	~/.ao/dev/running.json        → "-dev"            (AO dev, unchanged)
//	~/.orkestra/running.json      → "--orkestra"
//	~/.orkestra/dev/running.json  → "--orkestra-dev"  (must not collide with AO dev)
//
// A dot-prefixed parent other than .ao is a sibling app's state root, so it is
// folded into the name; any other parent (e.g. an AO_RUN_FILE in /tmp/x) is not.
func PipeSuffix(runFilePath string) string {
	if runFilePath == "" {
		return ""
	}
	dir := filepath.Dir(runFilePath)
	base := filepath.Base(dir)
	if base == ".ao" || base == "." || base == "" || base == string(filepath.Separator) {
		return ""
	}
	name := base
	if parent := filepath.Base(filepath.Dir(dir)); strings.HasPrefix(parent, ".") && parent != ".ao" && parent != "." {
		name = parent + "-" + base
	}
	return "-" + unsafePipeChars.ReplaceAllString(name, "-")
}
