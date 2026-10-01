package config

import "os"

// UpstreamUpdatesEnv is the single opt-in for anything that talks to the
// upstream AO project on GitHub (release feed, pricing catalog origin). Orkestra
// is a local fork: unless this is exactly "on", nothing reaches upstream. The
// desktop app reads the same variable (frontend/src/shared/upstream-updates.ts).
const UpstreamUpdatesEnv = "ORKESTRA_UPSTREAM_UPDATES"

// UpstreamUpdatesEnabled reports whether the upstream opt-in is set.
func UpstreamUpdatesEnabled() bool {
	return os.Getenv(UpstreamUpdatesEnv) == "on"
}
