package playbook

import (
	"os"
	"strings"
	"testing"
)

// Orkestra D4: the resume hint runs this Orkestra's CLI by path, not the `ao`
// on PATH (which may be the separately installed upstream AO).
func TestDigestResumeUsesOrkestraCLIPath(t *testing.T) {
	cli := `C:\Program Files\Orkestra\resources\daemon\ao.exe`
	r := Run{
		Status:     RunStopped,
		StopReason: "T002: kabul kırmızı",
		Options:    Options{Path: `C:\proje\playbook.md`},
		Tasks: []TaskState{
			{Task: Task{ID: "T001"}, Status: StatusPassed},
			{Task: Task{ID: "T002"}, Status: StatusFailed},
		},
	}
	got := Digest(r, cli)
	want := "`& \"" + cli + "\" playbook run \"" + `C:\proje\playbook.md` + "\"`"
	if !strings.Contains(got, want) {
		t.Fatalf("digest = %q, want resume command %s", got, want)
	}
	if strings.Contains(got, "`ao playbook") {
		t.Fatalf("digest still points at PATH ao: %q", got)
	}
}

func TestServiceDefaultsCLIToOwnExecutable(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Skip(err)
	}
	if s := New(Deps{DataDir: t.TempDir()}); s.cli != exe {
		t.Fatalf("cli = %q, want %q", s.cli, exe)
	}
	if s := New(Deps{DataDir: t.TempDir(), CLIPath: "x"}); s.cli != "x" {
		t.Fatalf("explicit CLIPath ignored: %q", s.cli)
	}
}
