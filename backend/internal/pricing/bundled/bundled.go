// Package bundled ships a snapshot of pricing/catalog/v1 inside the daemon so
// Orkestra can price usage without contacting the upstream catalog origin
// (raw.githubusercontent.com). The copy is kept identical to the repository
// catalog by TestBundledCatalogMatchesRepository.
package bundled

import (
	"embed"
	"io/fs"
	"net/http"
	"strings"

	"github.com/aoagents/agent-orchestrator/backend/internal/pricing"
)

//go:embed v1
var catalog embed.FS

// manifestURL is a reserved, never-resolvable origin (RFC 2606 .invalid):
// requests to it are answered from the embedded files by the transport below.
const manifestURL = "https://bundled.pricing.invalid/v1/manifest.json"

// NewFetcher returns the standard pricing fetcher, with all its validation,
// reading the embedded catalog instead of the network.
func NewFetcher() (*pricing.Fetcher, error) {
	return pricing.NewFetcher(&http.Client{Transport: embeddedTransport{}}, manifestURL)
}

type embeddedTransport struct{}

func (embeddedTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.URL.Host != "bundled.pricing.invalid" {
		return nil, fs.ErrPermission // never proxy anywhere else
	}
	name := strings.TrimPrefix(request.URL.Path, "/")
	body, err := catalog.Open(name)
	if err != nil {
		return &http.Response{StatusCode: http.StatusNotFound, Body: http.NoBody, Header: http.Header{}, Request: request}, nil
	}
	return &http.Response{StatusCode: http.StatusOK, Body: body, Header: http.Header{"Content-Type": {"application/json"}}, Request: request}, nil
}
