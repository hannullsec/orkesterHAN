package usage

import (
	"context"
	"path/filepath"
	"strings"

	"github.com/aoagents/agent-orchestrator/backend/internal/service/codexslots"
)

// CodexRoots is one Codex home's transcript directories (Orkestra O3).
type CodexRoots struct {
	Sessions string
	Archived string
}

// codexSlotRoots returns the transcript roots of every Codex slot other than
// primaryHome, following ORKESTRA_CODEX_SLOTS ("off" disables extra slots).
func codexSlotRoots(homeDir, primaryHome string, getenv func(string) string) []CodexRoots {
	if getenv != nil && strings.EqualFold(strings.TrimSpace(getenv(codexslots.EnvSlots)), "off") {
		return nil
	}
	seen := map[string]bool{normalizeRoot(primaryHome): true}
	var roots []CodexRoots
	for _, slot := range codexslots.DefaultSlots(homeDir, getenv) {
		key := normalizeRoot(slot.Home)
		if seen[key] {
			continue
		}
		seen[key] = true
		roots = append(roots, CodexRoots{
			Sessions: filepath.Join(slot.Home, "sessions"),
			Archived: filepath.Join(slot.Home, "archived_sessions"),
		})
	}
	return roots
}

func normalizeRoot(path string) string {
	return strings.ToLower(filepath.Clean(path))
}

// CodexSessionRoots lists the live-session roots of the primary home and all slots.
func (r SourceRoots) CodexSessionRoots() []string {
	roots := []string{r.CodexSessions}
	for _, slot := range r.CodexSlots {
		roots = append(roots, slot.Sessions)
	}
	return roots
}

// CodexAllRoots lists live and archived roots of the primary home and all slots.
func (r SourceRoots) CodexAllRoots() []string {
	roots := []string{r.CodexSessions, r.CodexArchived}
	for _, slot := range r.CodexSlots {
		roots = append(roots, slot.Sessions, slot.Archived)
	}
	return roots
}

func (c *Collector) withinCodexSessions(ctx context.Context, path string) bool {
	for _, root := range c.roots.CodexSessionRoots() {
		if root != "" && pathWithinRoot(ctx, path, root) {
			return true
		}
	}
	return false
}
