package voice

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestRealWhisperTranscribesTurkish runs the real binary and model from the
// default layout (or ORKESTRA_WHISPER_*) against a Turkish sample, the way the
// daemon does: Preload at start-up, then the first dictation must be quick
// (acceptance: under 10 s once warm; the cold first inference was ~80 s). Opt-in:
// ORKESTRA_VOICE_INTEGRATION=1, sample at ORKESTRA_VOICE_SAMPLE or
// ~/.orkestra/voice/samples/iyi-gunler.wav.
func TestRealWhisperTranscribesTurkish(t *testing.T) {
	if os.Getenv("ORKESTRA_VOICE_INTEGRATION") != "1" {
		t.Skip("set ORKESTRA_VOICE_INTEGRATION=1 to run against the real whisper-server")
	}
	home, _ := os.UserHomeDir()
	state := filepath.Join(home, ".orkestra")
	sample := os.Getenv("ORKESTRA_VOICE_SAMPLE")
	if sample == "" {
		sample = filepath.Join(state, "voice", "samples", "iyi-gunler.wav")
	}
	svc := New(ConfigFromEnv(state), nil)
	defer svc.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Minute)
	defer cancel()
	began := time.Now()
	svc.Preload(os.Getenv)
	var st Status
	for st = svc.Status(ctx); !st.Running; st = svc.Status(ctx) {
		if !st.Starting && st.Reason != "" {
			t.Fatalf("preload failed: %+v", st)
		}
		if ctx.Err() != nil {
			t.Fatal("preload did not finish")
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Logf("preload + warm-up: %s", time.Since(began).Round(time.Millisecond))

	audio, err := os.ReadFile(sample)
	if err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, _ := form.CreateFormFile("file", "sample.wav")
	_, _ = part.Write(audio)
	_ = form.WriteField("language", Language)
	_ = form.WriteField("response_format", "json")
	_ = form.Close()
	dictation := time.Now()
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, st.URL+"/inference", &body)
	req.Header.Set("Content-Type", form.FormDataContentType())
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var out struct{ Text string }
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("decode %s: %v", raw, err)
	}
	took := time.Since(dictation)
	t.Logf("first dictation after warm-up: %s, transcript: %q", took.Round(time.Millisecond), out.Text)
	if took > 10*time.Second {
		t.Fatalf("first dictation took %s, want < 10s after warm-up", took)
	}
	if !strings.Contains(strings.ToLower(out.Text), "günler") {
		t.Fatalf("transcript %q does not contain the Turkish sample", out.Text)
	}
}
