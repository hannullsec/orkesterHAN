package project

import "testing"

// Orkestra O1: Turkish folder names yield an ASCII slug that passes
// storage-path validation instead of INVALID_PROJECT_ID.
func TestDefaultProjectIDTransliteratesTurkish(t *testing.T) {
	cases := map[string]string{
		"/home/koç/Türkçe Proje ğüşİöç":    "turkce-proje-gusioc",
		"/tmp/ÇĞIİÖŞÜ çğıiöşü":             "cgiiosu-cgiiosu",
		"/tmp/plain-repo":                  "plain-repo",
		"/tmp/My Repo.v2":                  "my-repo.v2",
		"/tmp/ışık (yedek)":                "isik-yedek",
	}
	for path, want := range cases {
		got := defaultProjectID(path)
		if string(got) != want {
			t.Errorf("defaultProjectID(%q) = %q, want %q", path, got, want)
		}
		if err := validateProjectID(got); err != nil {
			t.Errorf("defaultProjectID(%q) = %q fails validation: %v", path, got, err)
		}
	}
}
