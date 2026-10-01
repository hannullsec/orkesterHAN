package playbook

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type gaveUpWorker struct{ durum string }

func (w gaveUpWorker) Round(_ context.Context, req RoundRequest) (RoundResult, error) {
	if err := os.WriteFile(filepath.Join(req.Dir, "t001.txt"), []byte("T001"), 0o644); err != nil {
		return RoundResult{}, err
	}
	return RoundResult{Summary: Summarize(`{"durum":"` + w.durum + `","dosyalar":[],"ozet":"erişim engeli"}`), Tokens: 5}, nil
}

// Orkestra (fayda-token-test sorun 2): a worker that reports it could not do
// the task fails the task even when a weak acceptance command is green.
func TestWorkerGaveUpFailsTaskDespiteGreenGate(t *testing.T) {
	for _, durum := range []string{"yapamadim", "yapamadım", "basarisiz"} {
		t.Run(durum, func(t *testing.T) {
			dir := gitRepo(t, map[string]string{"playbook.md": "- [ ] T001: bir\n  kabul: cat t001.txt\n"})
			_, r := runToEnd(t, gaveUpWorker{durum: durum}, dir, Options{})
			if r.Status != RunStopped || r.Tasks[0].Status != StatusFailed {
				t.Fatalf("status=%s task=%s reason=%q", r.Status, r.Tasks[0].Status, r.StopReason)
			}
			if !strings.Contains(r.StopReason, durum) {
				t.Fatalf("stop reason %q does not name the worker's verdict", r.StopReason)
			}
			if _, err := os.Stat(filepath.Join(dir, "t001.txt")); !os.IsNotExist(err) {
				t.Fatal("given-up task was integrated into the user's directory")
			}
			if b, _ := os.ReadFile(filepath.Join(dir, "playbook.md")); strings.Contains(string(b), "[x]") {
				t.Fatal("given-up task was ticked")
			}
		})
	}
}

func TestWorkerGaveUp(t *testing.T) {
	for summary, want := range map[string]bool{
		"yapamadim: x": true, "yapamadım: x": true, "basarisiz: x": true, "Başarısız: x": true,
		"bitti: x": false, "ham: yapamadim değil": false, "": false,
	} {
		if got := workerGaveUp(summary); got != want {
			t.Errorf("workerGaveUp(%q) = %v, want %v", summary, got, want)
		}
	}
}
