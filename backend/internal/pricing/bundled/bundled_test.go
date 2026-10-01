package bundled

import (
	"bytes"
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func TestBundledFetcherServesAValidCatalog(t *testing.T) {
	fetcher, err := NewFetcher()
	if err != nil {
		t.Fatal(err)
	}
	result, err := fetcher.Fetch(context.Background(), "", false)
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	if result.Catalog == nil || result.NotModified {
		t.Fatalf("Fetch = %+v, want a full catalog", result)
	}
}

// The embedded copy must not drift from the repository catalog it mirrors.
func TestBundledCatalogMatchesRepository(t *testing.T) {
	repo := filepath.Join("..", "..", "..", "..", "pricing", "catalog")
	if _, err := os.Stat(repo); err != nil {
		t.Skipf("repository catalog not found at %s", repo)
	}
	err := fs.WalkDir(os.DirFS(repo), "v1", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		want, err := os.ReadFile(filepath.Join(repo, filepath.FromSlash(path)))
		if err != nil {
			return err
		}
		got, err := catalog.ReadFile(path)
		if err != nil {
			t.Errorf("%s missing from bundled catalog; re-copy pricing/catalog/v1", path)
			return nil
		}
		if !bytes.Equal(bytes.ReplaceAll(got, []byte("\r\n"), []byte("\n")), bytes.ReplaceAll(want, []byte("\r\n"), []byte("\n"))) {
			t.Errorf("%s differs from pricing/catalog; re-copy pricing/catalog/v1", path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
