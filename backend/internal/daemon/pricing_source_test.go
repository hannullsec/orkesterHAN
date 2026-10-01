package daemon

import (
	"context"
	"errors"
	"net/http"
	"testing"
)

type refuseTransport struct{}

func (refuseTransport) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("network must not be used")
}

// With the upstream opt-in closed, pricing comes from the embedded catalog and
// never touches the network; the opt-in restores the upstream fetcher.
func TestDefaultPricingFetcherIsOfflineUnlessUpstreamOptIn(t *testing.T) {
	saved := http.DefaultTransport
	http.DefaultTransport = refuseTransport{}
	t.Cleanup(func() { http.DefaultTransport = saved })

	offline, err := defaultPricingFetcher(false)
	if err != nil {
		t.Fatal(err)
	}
	result, err := offline.Fetch(context.Background(), "", false)
	if err != nil || result.Catalog == nil {
		t.Fatalf("offline Fetch = %+v, %v; want embedded catalog without network", result, err)
	}

	upstream, err := defaultPricingFetcher(true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := upstream.Fetch(context.Background(), "", false); err == nil {
		t.Fatal("upstream fetcher succeeded with the network refused; want it to use the network")
	}
}
