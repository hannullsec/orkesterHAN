package importer

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Orkestra H3: a remote-less folder can be imported without creating or
// adding any origin remote.
func TestPrepareGitLocalOnlySkipsRemoteActions(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "README.md"), []byte("yerel\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	svc := New(Deps{Store: newFakeStore()})

	result, err := svc.PrepareGit(ctx, GitPreparationInput{
		ImportKind:      ImportKindProject,
		Path:            root,
		ApprovedActions: []string{GitPreparationActionInit, GitPreparationActionCommit},
		LocalOnly:       true,
	})
	if err != nil {
		t.Fatalf("PrepareGit: %v", err)
	}
	for _, event := range result.Events {
		if event.State == GitPreparationEventError {
			t.Fatalf("event failed: %#v", event)
		}
		if event.Action == GitPreparationActionSetRemote || event.Action == GitPreparationActionCreateRemoteRepository {
			t.Fatalf("remote action ran in local-only import: %#v", event)
		}
	}
	if out, err := exec.Command("git", "-C", root, "show", "HEAD:README.md").CombinedOutput(); err != nil || string(out) != "yerel\n" {
		t.Fatalf("committed README = %q, %v", out, err)
	}
	if out, _ := exec.Command("git", "-C", root, "remote").CombinedOutput(); strings.TrimSpace(string(out)) != "" {
		t.Fatalf("remotes = %q, want none", out)
	}
	wantActions(t, result.Validation.Root.RequiredActions, []string{GitPreparationActionCreateRemoteRepository})
}
