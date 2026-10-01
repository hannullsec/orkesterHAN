package runfile

import (
	"path/filepath"
	"testing"
)

func TestPipeSuffix(t *testing.T) {
	home := filepath.Join(string(filepath.Separator)+"Users", "koç")
	cases := map[string]string{
		"": "",
		filepath.Join(home, ".ao", "running.json"):                                  "",
		filepath.Join(home, ".ao", "dev", "running.json"):                           "-dev",
		filepath.Join(home, ".orkestra", "running.json"):                            "--orkestra",
		filepath.Join(home, ".orkestra", "dev", "running.json"):                     "--orkestra-dev",
		filepath.Join(string(filepath.Separator)+"tmp", "lab data", "running.json"): "-lab-data",
	}
	for path, want := range cases {
		if got := PipeSuffix(path); got != want {
			t.Errorf("PipeSuffix(%q) = %q, want %q", path, got, want)
		}
	}
	if PipeSuffix(filepath.Join(home, ".ao", "dev", "running.json")) == PipeSuffix(filepath.Join(home, ".orkestra", "dev", "running.json")) {
		t.Fatal("AO dev and Orkestra dev share a pipe suffix")
	}
}
