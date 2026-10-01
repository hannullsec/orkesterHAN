package agent

import (
	"os"
	"strings"
)

// EnvGlobalCodexSwitch re-enables AO's device-global Codex account switch.
const EnvGlobalCodexSwitch = "ORKESTRA_CODEX_GLOBAL_SWITCH"

func orkestraGlobalCodexSwitchEnabled() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv(EnvGlobalCodexSwitch)), "on")
}
