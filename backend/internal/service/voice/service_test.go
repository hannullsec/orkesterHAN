package voice

import (
	"context"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeServerEnv turns the test binary into a stand-in whisper-server: it
// serves on the --host/--port it was given and records its model argument.
const fakeServerEnv = "VOICE_FAKE_WHISPER_SERVER"

// fakeDelayEnv delays the fake server's listen to stand in for a slow model load.
const fakeDelayEnv = "VOICE_FAKE_WHISPER_DELAY_MS"

// fakeInferenceDelayEnv delays every /inference answer (the slow first inference).
const fakeInferenceDelayEnv = "VOICE_FAKE_WHISPER_INFERENCE_MS"

// fakeHitsEnv names a file the fake server appends one line to per /inference
// request: "<uploaded file name> <language> <wav bytes>".
const fakeHitsEnv = "VOICE_FAKE_WHISPER_HITS"

func TestMain(m *testing.M) {
	if os.Getenv(fakeServerEnv) == "1" {
		runFakeServer()
		return
	}
	os.Exit(m.Run())
}

func runFakeServer() {
	var host, port, model string
	args := os.Args[1:]
	for i := 0; i+1 < len(args); i++ {
		switch args[i] {
		case "--host":
			host = args[i+1]
		case "--port":
			port = args[i+1]
		case "-m":
			model = args[i+1]
		}
	}
	if _, err := os.Stat(model); err != nil { // relative to cmd.Dir
		os.Exit(3)
	}
	if ms, _ := strconv.Atoi(os.Getenv(fakeDelayEnv)); ms > 0 {
		time.Sleep(time.Duration(ms) * time.Millisecond) // simulates the model load
	}
	ln, err := net.Listen("tcp", net.JoinHostPort(host, port))
	if err != nil {
		os.Exit(2)
	}
	_ = http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/inference" {
			if ms, _ := strconv.Atoi(os.Getenv(fakeInferenceDelayEnv)); ms > 0 {
				time.Sleep(time.Duration(ms) * time.Millisecond)
			}
			if hits := os.Getenv(fakeHitsEnv); hits != "" && r.ParseMultipartForm(1<<20) == nil {
				if f, h, err := r.FormFile("file"); err == nil {
					_ = f.Close()
					line := h.Filename + " " + r.FormValue("language") + " " + strconv.FormatInt(h.Size, 10) + "\n"
					if out, err := os.OpenFile(hits, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
						_, _ = out.WriteString(line)
						_ = out.Close()
					}
				}
			}
		}
		_, _ = w.Write([]byte(`{"text":"merhaba"}`))
	}))
}

func writeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestStatusUnavailableWhenFilesMissing(t *testing.T) {
	t.Setenv(BinEnv, "")
	t.Setenv(ModelEnv, "")
	svc := New(ConfigFromEnv(t.TempDir()), nil)
	st := svc.Status(context.Background())
	if st.Available || !strings.Contains(st.Reason, "whisper-server not found") {
		t.Fatalf("status = %+v, want unavailable with reason", st)
	}
	started, err := svc.Start(context.Background())
	if err != nil || started.Available || started.Running {
		t.Fatalf("Start = %+v, %v; want graceful unavailable", started, err)
	}
}

func TestConfigFromEnvPrefersCudaAndTurbo(t *testing.T) {
	t.Setenv(BinEnv, "")
	t.Setenv(ModelEnv, "")
	dir := t.TempDir()
	exe := "whisper-server"
	if filepath.Separator == '\\' {
		exe += ".exe"
	}
	writeFile(t, filepath.Join(dir, "voice", "bin", "cpu", exe))
	writeFile(t, filepath.Join(dir, "voice", "models", "ggml-small.bin"))
	cfg := ConfigFromEnv(dir)
	if !strings.HasSuffix(cfg.Model, "ggml-small.bin") || !strings.Contains(cfg.Bin, filepath.Join("bin", "cpu")) {
		t.Fatalf("cpu-only cfg = %+v", cfg)
	}
	writeFile(t, filepath.Join(dir, "voice", "bin", "cuda", exe))
	writeFile(t, filepath.Join(dir, "voice", "models", "ggml-large-v3-turbo.bin"))
	cfg = ConfigFromEnv(dir)
	if !strings.HasSuffix(cfg.Model, "ggml-large-v3-turbo.bin") || !strings.Contains(cfg.Bin, filepath.Join("bin", "cuda")) {
		t.Fatalf("cuda cfg = %+v", cfg)
	}
	t.Setenv(BinEnv, "/custom/bin")
	if got := ConfigFromEnv(dir).Bin; got != "/custom/bin" {
		t.Fatalf("env override ignored: %s", got)
	}
}

func TestStartSpawnsLoopbackServerOnceAndCloseStopsIt(t *testing.T) {
	t.Setenv(fakeServerEnv, "1")
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	model := filepath.Join(t.TempDir(), "ggml-test.bin")
	writeFile(t, model)
	svc := New(Config{Bin: self, Model: model}, nil)
	defer svc.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	st, err := svc.Start(ctx)
	if err != nil || !st.Running {
		t.Fatalf("Start = %+v, %v", st, err)
	}
	if !strings.HasPrefix(st.URL, "http://127.0.0.1:") {
		t.Fatalf("url %q is not loopback", st.URL)
	}
	again, err := svc.Start(ctx)
	if err != nil || again.URL != st.URL {
		t.Fatalf("second Start = %+v, %v; want same child", again, err)
	}
	if got := svc.Status(ctx); !got.Running || got.URL != st.URL {
		t.Fatalf("Status = %+v", got)
	}
	resp, err := http.Get(st.URL + "/inference")
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()

	svc.Close()
	if got := svc.Status(ctx); got.Running {
		t.Fatalf("still running after Close: %+v", got)
	}
	if _, err := svc.Start(ctx); err == nil {
		t.Fatal("Start after Close should fail")
	}
}

func fakeService(t *testing.T) *Service {
	t.Helper()
	t.Setenv(fakeServerEnv, "1")
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	model := filepath.Join(t.TempDir(), "ggml-test.bin")
	writeFile(t, model)
	svc := New(Config{Bin: self, Model: model}, nil)
	t.Cleanup(svc.Close)
	return svc
}

// A slow model load must not block Status, must be shared by concurrent
// Start callers, and must survive the first caller giving up.
func TestSlowStartDoesNotHoldTheLock(t *testing.T) {
	t.Setenv(fakeDelayEnv, "1500")
	svc := fakeService(t)

	impatient, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	if st, err := svc.Start(impatient); err == nil || !st.Starting {
		t.Fatalf("impatient Start = %+v, %v; want Starting with ctx error", st, err)
	}

	began := time.Now()
	st := svc.Status(context.Background())
	if elapsed := time.Since(began); elapsed > 200*time.Millisecond {
		t.Fatalf("Status waited %v during a start", elapsed)
	}
	if !st.Starting || st.Running {
		t.Fatalf("Status during start = %+v", st)
	}

	ctx, cancelAll := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancelAll()
	var wg sync.WaitGroup
	urls := make([]string, 3)
	for i := range urls {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			got, err := svc.Start(ctx)
			if err != nil {
				t.Errorf("Start %d: %v", i, err)
			}
			urls[i] = got.URL
		}(i)
	}
	wg.Wait()
	if urls[0] == "" || urls[0] != urls[1] || urls[1] != urls[2] {
		t.Fatalf("concurrent Start URLs = %v; want one shared child", urls)
	}
	if st := svc.Status(ctx); !st.Running || st.Starting {
		t.Fatalf("Status after start = %+v", st)
	}
}

func TestCloseDuringStartReleasesWaiters(t *testing.T) {
	t.Setenv(fakeDelayEnv, "3000")
	svc := fakeService(t)
	errc := make(chan error, 1)
	go func() {
		_, err := svc.Start(context.Background())
		errc <- err
	}()
	time.Sleep(200 * time.Millisecond)
	svc.Close()
	select {
	case err := <-errc:
		if err == nil {
			t.Fatal("Start succeeded after Close")
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Start still waiting after Close")
	}
	if st := svc.Status(context.Background()); st.Running {
		t.Fatalf("running after Close: %+v", st)
	}
}

// Start counts as ready only after one warm-up inference with a silent clip.
func TestStartWarmsWithOneSilentInference(t *testing.T) {
	hits := filepath.Join(t.TempDir(), "hits.txt")
	t.Setenv(fakeHitsEnv, hits)
	svc := fakeService(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if st, err := svc.Start(ctx); err != nil || !st.Running {
		t.Fatalf("Start = %+v, %v", st, err)
	}
	if _, err := svc.Start(ctx); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(hits)
	if err != nil {
		t.Fatal(err)
	}
	// 1 s of 16 kHz PCM16 + 44-byte header; the second Start does not warm again.
	if want := "warm.wav tr 32044\n"; string(got) != want {
		t.Fatalf("warm-up requests = %q, want %q", got, want)
	}
}

// Preload starts in the background; while the first inference runs the
// server is "starting", not ready, so the UI does not record yet.
func TestPreloadStartsInBackgroundAndStaysStartingUntilWarm(t *testing.T) {
	t.Setenv(fakeInferenceDelayEnv, "1500")
	svc := fakeService(t)
	ctx := context.Background()
	svc.Preload(func(string) string { return "" })
	deadline := time.Now().Add(20 * time.Second)
	sawStarting := false
	for time.Now().Before(deadline) {
		st := svc.Status(ctx)
		if st.Running {
			if !sawStarting {
				t.Fatal("never reported starting during warm-up")
			}
			if st.URL == "" {
				t.Fatalf("running without url: %+v", st)
			}
			return
		}
		if st.Starting {
			sawStarting = true
			if st.URL != "" {
				t.Fatalf("url exposed before warm-up finished: %+v", st)
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("preload did not finish")
}

func TestPreloadOffAndUnavailableDoNothing(t *testing.T) {
	svc := fakeService(t)
	svc.Preload(func(k string) string {
		if k == PreloadEnv {
			return "off"
		}
		return ""
	})
	time.Sleep(300 * time.Millisecond)
	if st := svc.Status(context.Background()); st.Running || st.Starting {
		t.Fatalf("preload ran despite %s=off: %+v", PreloadEnv, st)
	}
	missing := New(Config{Bin: filepath.Join(t.TempDir(), "none.exe"), Model: "none"}, nil)
	defer missing.Close()
	missing.Preload(func(string) string { return "" })
	if st := missing.Status(context.Background()); st.Available || st.Starting {
		t.Fatalf("unavailable service started: %+v", st)
	}
}
