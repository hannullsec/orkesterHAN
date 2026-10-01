// Package voice runs a local whisper.cpp server for the renderer's
// speech-to-prompt button. The daemon owns the child process: it binds only to
// 127.0.0.1 on a random free port, is preloaded and warmed at daemon start
// (Preload; ORKESTRA_VOICE_PRELOAD=off keeps it lazy), and dies with the
// daemon. Audio never leaves the machine.
package voice

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/process"
)

const (
	// BinEnv overrides the whisper-server executable path.
	BinEnv = "ORKESTRA_WHISPER_BIN"
	// ModelEnv overrides the ggml model path.
	ModelEnv = "ORKESTRA_WHISPER_MODEL"
	// PreloadEnv set to "off" keeps the lazy start: no whisper-server (and no
	// GPU memory) until the first dictation.
	PreloadEnv = "ORKESTRA_VOICE_PRELOAD"
	// Language is fixed: the feature exists for Turkish dictation.
	Language = "tr"

	readyTimeout = 90 * time.Second
	// warmTimeout bounds the first inference, which on a small GPU compiles
	// kernels and takes about 80 s; the server counts as ready only after it.
	warmTimeout = 5 * time.Minute
)

// Status is what the renderer needs to decide whether to show the button and
// where to send audio.
type Status struct {
	Available bool
	Running   bool
	// Starting is true while the child loads its model and runs the warm-up
	// inference; Status never waits on it.
	Starting bool
	URL      string
	Reason   string
}

// Config locates the binary and model.
type Config struct {
	Bin   string
	Model string
}

// ConfigFromEnv resolves paths from the environment, falling back to the
// prototype layout under stateDir: voice/bin/{cuda,cpu}/whisper-server.exe and
// voice/models/ggml-large-v3-turbo.bin (small when only the CPU build exists).
func ConfigFromEnv(stateDir string) Config {
	cfg := Config{Bin: os.Getenv(BinEnv), Model: os.Getenv(ModelEnv)}
	root := filepath.Join(stateDir, "voice")
	exe := "whisper-server"
	if filepath.Separator == '\\' {
		exe += ".exe"
	}
	cpuOnly := false
	if cfg.Bin == "" {
		cfg.Bin = filepath.Join(root, "bin", "cuda", exe)
		if !fileExists(cfg.Bin) {
			cfg.Bin = filepath.Join(root, "bin", "cpu", exe)
			cpuOnly = true
		}
	}
	if cfg.Model == "" {
		cfg.Model = filepath.Join(root, "models", "ggml-large-v3-turbo.bin")
		if small := filepath.Join(root, "models", "ggml-small.bin"); (cpuOnly || !fileExists(cfg.Model)) && fileExists(small) {
			cfg.Model = small
		}
	}
	return cfg
}

// Service supervises at most one whisper-server child.
type Service struct {
	cfg Config
	log *slog.Logger

	// ctx outlives any single request so one caller's cancellation cannot
	// abort a start other callers are waiting on; Close cancels it.
	ctx    context.Context
	cancel context.CancelFunc

	mu       sync.Mutex
	cmd      *exec.Cmd
	url      string
	exited   chan struct{}
	starting chan struct{} // non-nil while a start is in flight; closed when it settles
	lastErr  string
	closed   bool
}

// New builds a stopped service.
func New(cfg Config, log *slog.Logger) *Service {
	if log == nil {
		log = slog.Default()
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Service{cfg: cfg, log: log, ctx: ctx, cancel: cancel}
}

// Preload starts and warms the server in the background (daemon start-up),
// so the first real dictation does not pay the model load and first-inference
// cost. No-op when voice is unavailable or PreloadEnv is "off".
func (s *Service) Preload(getenv func(string) string) {
	if strings.EqualFold(strings.TrimSpace(getenv(PreloadEnv)), "off") {
		return
	}
	s.mu.Lock()
	reason := s.unavailableReason()
	s.mu.Unlock()
	if reason != "" {
		return
	}
	go func() {
		started := time.Now()
		if _, err := s.Start(s.ctx); err != nil {
			s.log.Warn("voice: preload failed", "err", err)
			return
		}
		s.log.Info("voice: preloaded", "took", time.Since(started).Round(time.Millisecond))
	}()
}

// Status reports availability without starting anything.
func (s *Service) Status(context.Context) Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	if reason := s.unavailableReason(); reason != "" {
		return Status{Reason: reason}
	}
	return Status{Available: true, Running: s.runningLocked(), Starting: s.starting != nil, URL: s.urlIfRunning(), Reason: s.lastErr}
}

// Start ensures the server is listening and returns its status. The model
// load happens outside the lock: concurrent callers share one in-flight start
// and Status keeps answering immediately. ctx only bounds this caller's wait.
func (s *Service) Start(ctx context.Context) (Status, error) {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return Status{}, errors.New("voice: daemon is shutting down")
	}
	if reason := s.unavailableReason(); reason != "" {
		s.mu.Unlock()
		return Status{Reason: reason}, nil
	}
	if s.runningLocked() {
		defer s.mu.Unlock()
		return Status{Available: true, Running: true, URL: s.url}, nil
	}
	wait := s.starting
	if wait == nil {
		wait = make(chan struct{})
		s.starting = wait
		go s.startChild(wait)
	}
	s.mu.Unlock()

	select {
	case <-wait:
	case <-ctx.Done():
		return Status{Available: true, Starting: true}, ctx.Err()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.runningLocked() {
		return Status{Available: true, Running: true, URL: s.url}, nil
	}
	return Status{Available: true, Reason: s.lastErr}, errors.New(s.lastErr)
}

// startChild spawns and waits for readiness without holding s.mu, then
// publishes the result and releases every waiter.
func (s *Service) startChild(done chan struct{}) {
	cmd, url, exited, err := s.spawn(s.ctx)
	if err == nil {
		// Still "starting" for callers: the first inference is the slow one.
		if werr := warm(s.ctx, url); werr != nil {
			s.log.Warn("voice: warm-up inference failed", "err", werr)
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	defer close(done)
	s.starting = nil
	if err != nil {
		s.lastErr = err.Error()
		return
	}
	if s.closed { // Close ran while we were loading; do not leak the child.
		_ = cmd.Process.Kill()
		<-exited
		s.lastErr = "voice: daemon is shutting down"
		return
	}
	s.cmd, s.url, s.exited, s.lastErr = cmd, url, exited, ""
	s.log.Info("voice: whisper-server listening", "url", url, "model", s.cfg.Model)
}

// Close kills the child. Safe to call more than once.
func (s *Service) Close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	s.cancel()
	s.killLocked()
}

func (s *Service) unavailableReason() string {
	if !fileExists(s.cfg.Bin) {
		return fmt.Sprintf("whisper-server not found at %s (set %s)", s.cfg.Bin, BinEnv)
	}
	if !fileExists(s.cfg.Model) {
		return fmt.Sprintf("whisper model not found at %s (set %s)", s.cfg.Model, ModelEnv)
	}
	return ""
}

func (s *Service) runningLocked() bool {
	if s.cmd == nil {
		return false
	}
	select {
	case <-s.exited:
		return false
	default:
		return true
	}
}

func (s *Service) urlIfRunning() string {
	if s.runningLocked() {
		return s.url
	}
	return ""
}

func (s *Service) spawn(ctx context.Context) (*exec.Cmd, string, chan struct{}, error) {
	port, err := freeLoopbackPort()
	if err != nil {
		return nil, "", nil, fmt.Errorf("voice: pick port: %w", err)
	}
	// whisper.cpp opens the model with an ANSI path, which breaks on non-ASCII
	// user names (e.g. C:\Users\koç). Run from the model directory and pass
	// the bare file name instead.
	cmd := process.Command(s.cfg.Bin,
		"--host", "127.0.0.1",
		"--port", strconv.Itoa(port),
		"-m", filepath.Base(s.cfg.Model),
		"-l", Language,
	)
	cmd.Dir = filepath.Dir(s.cfg.Model)
	if err := cmd.Start(); err != nil {
		return nil, "", nil, fmt.Errorf("voice: start whisper-server: %w", err)
	}
	// Orkestra O7: dies with the daemon even when the daemon is force-killed.
	release, jobErr := process.KillWithParent(cmd)
	if jobErr != nil {
		s.log.Warn("voice: whisper-server not bound to daemon lifetime", "err", jobErr)
	}
	exited := make(chan struct{})
	go func() {
		err := cmd.Wait()
		release()
		s.log.Info("voice: whisper-server exited", "err", err)
		close(exited)
	}()
	addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	if err := waitListening(ctx, addr, exited); err != nil {
		_ = cmd.Process.Kill()
		<-exited
		return nil, "", nil, err
	}
	return cmd, "http://" + addr, exited, nil
}

func (s *Service) killLocked() {
	if s.runningLocked() {
		_ = s.cmd.Process.Kill()
		<-s.exited
	}
	s.cmd, s.url = nil, ""
}

func waitListening(ctx context.Context, addr string, exited <-chan struct{}) error {
	deadline := time.NewTimer(readyTimeout)
	defer deadline.Stop()
	tick := time.NewTicker(200 * time.Millisecond)
	defer tick.Stop()
	for {
		if conn, err := net.DialTimeout("tcp", addr, 200*time.Millisecond); err == nil {
			_ = conn.Close()
			return nil
		}
		select {
		case <-exited:
			return errors.New("voice: whisper-server exited during startup")
		case <-deadline.C:
			return errors.New("voice: whisper-server did not start listening in time")
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
		}
	}
}

// warm sends one short silent clip so whisper-server loads its model onto the
// GPU and compiles kernels before a user waits on it.
func warm(ctx context.Context, url string) error {
	ctx, cancel := context.WithTimeout(ctx, warmTimeout)
	defer cancel()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("file", "warm.wav")
	if err != nil {
		return err
	}
	if _, err := part.Write(silentWAV(time.Second)); err != nil {
		return err
	}
	for k, v := range map[string]string{"language": Language, "temperature": "0.0", "response_format": "json"} {
		if err := form.WriteField(k, v); err != nil {
			return err
		}
	}
	if err := form.Close(); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url+"/inference", &body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("voice: warm-up got HTTP %d", resp.StatusCode)
	}
	return nil
}

// silentWAV is d of 16 kHz mono PCM16 silence, the format the renderer sends.
func silentWAV(d time.Duration) []byte {
	const rate = 16000
	n := int(d.Seconds() * rate)
	b := make([]byte, 44+2*n)
	copy(b[0:], "RIFF")
	binary.LittleEndian.PutUint32(b[4:], uint32(36+2*n))
	copy(b[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(b[16:], 16)
	binary.LittleEndian.PutUint16(b[20:], 1) // PCM
	binary.LittleEndian.PutUint16(b[22:], 1) // mono
	binary.LittleEndian.PutUint32(b[24:], rate)
	binary.LittleEndian.PutUint32(b[28:], rate*2)
	binary.LittleEndian.PutUint16(b[32:], 2)
	binary.LittleEndian.PutUint16(b[34:], 16)
	copy(b[36:], "data")
	binary.LittleEndian.PutUint32(b[40:], uint32(2*n))
	return b
}

func freeLoopbackPort() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port, nil
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}
