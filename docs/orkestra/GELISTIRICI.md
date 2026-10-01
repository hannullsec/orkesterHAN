# orkesterHAN — Geliştirici belgesi

Bu belge, orkesterHAN'ı başka bir geliştiricinin ya da yapay zekânın devralabilmesi için yazıldı. Önce
[PATCHES.md](../../PATCHES.md) (her yamanın dosya listesi) ve upstream'in [AGENTS.md](../../AGENTS.md) /
[CLAUDE.md](../../CLAUDE.md) kurallarını oku; bu belge onların üstüne orkesterHAN'a özgü olanı anlatır.

- Depo: `https://github.com/hannullsec/orkesterHAN` (uygulama kökte, yardımcı betikler `moduller/`).
  Upstream: `Untrivial-ai/agent-orchestrator`, fork tabanı `e1c3c706e`.
- Lisans Apache-2.0; LICENSE olduğu gibi. Kod kopyası yalnız MIT/Apache kaynaklardan.

## 1. Mimari

```
 Electron (frontend/src/main.ts) ─────────────┐
   ├─ ana pencere: React renderer (frontend/src/renderer)
   ├─ masaüstü widget penceresi (?widget=mascot)  main/mascot-widget*.ts, push-to-talk.ts
   ├─ tepsi, medya izni (yalnız ses), UTF-8 kabuk probu
   └─ daemon'u başlatır: resources\daemon\ao.exe  ──► 127.0.0.1:3101 (HTTP + WS, /api/v1/...)
                                                        │
 Go daemon (backend/internal) ──────────────────────────┘
   ├─ session_manager ── oturum aç/kapat, runtimeEnv() ← CODEX_HOME (slot)
   ├─ service/codexslots ─ slot kaydı, kota okuma (codex app-server), Pick, kuyruk, kredi işaretleri
   ├─ service/playbook ── ayrıştırıcı, runner (entegrasyon worktree), işçi turu, kabul kapısı
   ├─ service/voice ──── whisper-server alt süreci (127.0.0.1, rastgele port), preload + ısıtma
   ├─ service/ccusage ── ccusage.exe ile 7 günlük token/maliyet
   ├─ service/chat ───── (upstream) + codex hata olaylarından kredi-bitti algılama
   └─ storage/sqlite ─── ~/.orkestra/data/ao.db (orkesterHAN migration'ları 9000+)
        │
        ▼ işçiler (her biri ayrı git worktree)
   claude (Max)   codex CODEX_HOME=~/.codex | ~/.codex-2 | ~/.codex-3
```

Dışarıya giden tek trafik model istekleri (Anthropic/OpenAI) ve kullanıcının kendi GitHub girişidir.

## 2. Modüller ve dosya yolları

### codexslots (A6) — Codex hesap slotları
- `backend/internal/service/codexslots/` — `slots.go` (kayıt, `List` paralel okuma, `Pick` + yumuşak rezervasyon,
  singleflight), `reader.go` (`codex app-server` `account/rateLimits/read`, `refreshToken=false`), `queue.go` (bellek kuyruğu,
  tekilleştirme, `Cancel`/`ErrQueuedRunning`), `credits.go` (`ClassifyProviderError`, `<veri>/codex-slots.json`).
- Kancalar: `session_manager/orkestra_codex_slots.go`, `session_manager/manager.go` (`Spawn`, `runtimeEnv`),
  `service/session/orkestra_codex_slots.go`, `httpd/controllers/orkestra_codex_slots.go` (`GET /api/v1/codex-slots`,
  `DELETE /api/v1/codex-slots/queue/{queueId}`), `daemon/orkestra_codex_slots.go`, `service/agent/orkestra_codex_switch.go`,
  `service/chat/orkestra_codex_errors.go`, `cli/spawn.go` (`--slot`).
- DB: `storage/sqlite/migrations/9001_orkestra_session_codex_slots.sql` + `store/orkestra_codex_slot_store.go`.

### playbook (A8)
- `backend/internal/service/playbook/`: `parse.go` (biçim), `next.go` (deterministik sıra), `runner.go` (entegrasyon worktree,
  cherry-pick, birleşik kabul, `merge --ff-only`), `worker.go` (claude `-p` / codex `exec`; özet şeması), `gate.go` (kabul
  komutu), `proc*.go` (Windows'ta `taskkill /T /F`, `WaitDelay`), `codex_slots.go` (tur başına slot seçimi,
  `codexWindowsSandboxArgs`: slotun `config.toml` `[windows] sandbox` değeri, okunamazsa `unelevated`,
  `ORKESTRA_CODEX_WINDOWS_SANDBOX` önceliği), `service.go` (çalıştır/iptal/`StopAll`).
- HTTP: `httpd/controllers/playbooks.go` (`/api/v1/playbook-runs`, `/{runId}`, `/{runId}/cancel`, `/api/v1/playbooks/next`).
- CLI: `cli/playbook.go` (`run|status|list|next|cancel`). Durum: `~/.orkestra/data/playbooks/<run>/state.json`.

### voice (A9)
- `backend/internal/service/voice/service.go`: `ConfigFromEnv` (`~/.orkestra/voice/...`), `Preload` (daemon açılışında;
  `ORKESTRA_VOICE_PRELOAD=off` kapatır), `Start` (tek başlatma, kilit dışında), `warm` (1 sn sessiz 16 kHz WAV ile
  `/inference`; bitene kadar `Starting=true`, URL verilmez), model göreli adla (`cmd.Dir`) — ANSI yol / `ç` sorunu.
  Alt süreç `internal/process.KillWithParent` ile daemon'a bağlı (Windows iş nesnesi; daemon ölünce whisper da ölür).
- Bağlantı: `daemon/daemon.go` (`voiceSvc.Preload(os.Getenv)`), `daemon/orkestra_paths.go` (`orkestraHome`),
  `httpd/controllers/voice.go` (`GET /api/v1/voice`, `POST /api/v1/voice/start`).
- Renderer: `lib/voice-capture.ts` (kayıt → WAV → `/inference`; 60 sn kayıt / çözümleme sınırı), `hooks/useVoiceReadiness.ts`
  (hazır/hazırlanıyor, yoklama, `useRecordingLimit`, `useVoiceStatusQuery` — sohbet kutusu olmayan ana maskot için),
  `components/chat/VoiceButton.tsx`, `hooks/useWidgetVoice.ts`. Electron: `src/main/media-permission.ts`.

### mascot / widget (A10)
- Renderer: `components/Mascot/` (`Mascot.tsx`, `mascot-atlas.ts`, `mascot-screen.ts` Türkçe piksel font, `MascotDock.tsx`,
  `MascotWidget.tsx`, `SpeechBubble.tsx`, `mascot-widget-root.tsx`), `lib/mascot-state.ts`, `hooks/useMascotState.ts`,
  `stores/mascot-store.ts` (`listening`, `voiceAvailable` — yalnız ses hazırken true), `lib/mascot-send.ts`, `lib/speech-history.ts`,
  `components/settings/DesktopMascotRows.tsx`. Durum girdileri: işçiler, playbook koşuları, Codex slotları, bildirimler,
  `api-client` daemon durumu (`subscribeApiDaemonStatus`) ve başlatma hataları (`subscribeSpawnFailures`). Atlas: `assets/mascot/atlas.png` (kaynak betik `moduller/maskot/gen_atlas.py`).
- Electron: `src/main/mascot-widget.ts`, `mascot-widget-geometry.ts`, `mascot-widget-prefs.ts`, `push-to-talk.ts`
  (`uiohook-napi`, yoksa `globalShortcut`), `src/shared/mascot-widget.ts` (IPC sözleşmesi; `dictate` ana maskottan widget'a),
  `preload.ts`. Çıkış dışı pencere kapanışı tercihi kalıcı değiştirmez (`savedEnabled`).

### usage (A7)
- `backend/internal/service/ccusage/`, `httpd/controllers/usage_ccusage.go` (`GET /api/v1/usage/ccusage`).
- Renderer: `routes/_shell.usage.tsx`, `components/UsageView.tsx`, `components/usage/QuotaMeter.tsx`,
  `hooks/useCcusageReport.ts`, `hooks/useCodexSlots.ts`, ana ekran özeti `HomePage.tsx`.

### Telemetri ve upstream kapatmaları
- `src/main.ts` (`AO_TELEMETRY_EVENTS/REMOTE` varsayılan `off`), `src/shared/telemetry.ts`, `posthog-config.ts`,
  `sentry-config.ts` (anahtarlar boş). Upstream istek kapısı: `src/shared/upstream-updates.ts`, Go `config/upstream.go`
  (`ORKESTRA_UPSTREAM_UPDATES=on`). Fiyat kataloğu gömülü: `pricing/bundled`. `cli/start.go` indirme yapmaz.

### Ayrı kimlik
- `~/.orkestra` (veri `~/.orkestra/data`, ses `~/.orkestra/voice`, keep-alive log `~/.orkestra/daemon.log`,
  Electron `userData` `~/.orkestra/electron`), port **3101** (dev 3102), appId `dev.orkestra.desktop`, `orkestra-app://`,
  pipe adları `ao-supervise--orkestra` / `ao-browser--orkestra` (`runfile/pipename.go`, `src/main/supervisor-pipe.ts`).
- Değişmeyenler (rebase kolaylığı): Go modül yolu, iç `ao` komut adı, `AO_*` değişken adları.

### Türkçe arayüz ve cila
- `i18n/tr.json` (tam çeviri), `shared/ui-locale.ts` (`DEFAULT_LOCALE="tr"`, `FALLBACK_LOCALE="en"`), `lib/theme.ts` (koyu).
  **Yeni i18n anahtarı her dil JSON'una eklenmeli** (kapsama testi); en/tr çevrilir, diğerleri İngilizce kalabilir.
  Testler dili `en`e sabitler (`renderer/test/setup.ts`), bu yüzden test beklentileri İngilizce metindir.

## 3. Windows'ta adım adım derleme

Gerekenler: Go **1.27.1**, Node **24** (npm ile), Git, PowerShell 7. Kullanıcı adında `ç` olduğu için yol sorunlarına dikkat
(SORUN-GIDERME §2).

```powershell
git clone https://github.com/hannullsec/orkesterHAN; cd orkesterHAN
# 1) bağımlılıklar
cd frontend; npm ci; cd ..
# 2) yalnız daemon (hızlı deneme için)
cd backend; go build -o ..\.orkbuild\orkestra.exe ./cmd/ao; cd ..
# 3) geliştirme modunda uygulama (daemon'u da derler: predev)
cd frontend; npm run dev
```

- `npm run build:daemon` daemon'u `frontend/daemon/ao.exe`'ye derler (paketleme bunu `resources\daemon`'a koyar).
- Daemon'u elle, kurulu AO'dan ayrı çalıştırmak için `AO_*` değişkenlerini temizle ya da ayrı veri/port ver:
  `$env:AO_DATA_DIR="$HOME\.orkestra\deneme"; $env:AO_PORT=3181; .\.orkbuild\orkestra.exe daemon`.
- API sözleşmesi değişince: `npm run api:spec` (kökte; `go generate ./internal/httpd/apispec/...`) ve `npm run api:ts`;
  `openapi.yaml` ile `frontend/src/api/schema.ts` birlikte commit'lenir. Yeni tip → `specgen/build.go` `schemaNames`.

## 4. Test komutları ve bilinen taban kırmızıları

```powershell
cd backend;  go build ./... ; go test ./...                      # tamamı ~10+ dk
go test ./internal/service/codexslots/ ./internal/service/playbook/ ./internal/service/voice/ ./internal/service/ccusage/
$env:ORKESTRA_VOICE_INTEGRATION=1; go test ./internal/service/voice -run TestRealWhisper -v   # gerçek whisper: ısıtma + ilk dikte < 10 sn
cd ..\frontend; npm run typecheck
npm test                                                         # tam vitest (yavaş makinede --maxWorkers=2 ver)
npx vitest run --maxWorkers=2 src/renderer/components/Mascot src/renderer/components/chat/VoiceButton.test.tsx
cd ..\moduller\maskot-widget; npm test                           # (bağımsız widget)
```

Windows'ta **tabanda da kırmızı** olan, orkesterHAN yamalarından bağımsız testler (yeni kırmızıyı bunlardan ayır):
- `httpd/controllers`: `TestListDirsRejectsRelativeAndMissingPaths`, `TestBridgeStatusConcurrentSecurePairing`
  (rename "Access is denied"), `TestProjectsAPI_Clone`.
- `daemon`: `TestStabilizeWorkingDirectoryChdirsToDataDir`, `TestWiring_StartSessionSpawnsScratchWithoutGitRepo`.
- `session_manager`: handoff / interface transition / spawn PATH testleri (~10).
- `cli`: `TestBrowserRequiresSessionAndValidWait`, `TestSpawnCommand_MissingProjectContext`, `TestSpawnResolvesProjectFromCWD`
  (ortamdan sızan `AO_*`; AO oturumu içinde koşarken `AO_*`'yi temizle).
- `service/usage`: continuation testleri (JSON içindeki Windows yolu).
- Frontend tam vitest: macOS imzalama/updater betikleri, Windows yol farkları (onlarca dosya; PATCHES §7). Yavaş makinede
  "Timeout waiting for worker to respond" hatası test hatası değildir; `--maxWorkers` düşür ve dosyayı tek başına koş.
- Güncel sayım ve karşılaştırma yöntemi: `git stash`'siz, temiz tabanda aynı komutu koşup başarısız test adlarını karşılaştır
  (`go test ./... 2>&1 | Select-String '^--- FAIL'`).

## 5. Installer üretimi

```powershell
cd frontend
npm run make          # premake: daemon + browser runtime + acp runtime derlenir; sonra NSIS
# çıktı: frontend\out\make\orkesterHAN Setup <sürüm>.exe  (+ .blockmap), paketli klasör: out\orkesterHAN-win32-x64
```

- Maker: `frontend/makers/maker-nsis` (electron-builder NSIS, `oneClick=false`, kullanıcı başına). Sürüm `frontend/package.json`.
- Kurulu uygulama ile duman testi: `.orkbuild/smoke-final.cjs` (ekranlar `.orkbuild/shots-final/`) — Türkçe arayüz, maskot,
  Kullanım 3 slot, widget konumu, ses → balon, Gönder'siz gönderim yok, playbook, kurulu AO etkilenmedi.
- Uzun sürer (daemon + runtime derlemesi); installer'ı yalnız dağıtım gerekince üret.

## 6. Kurallar

1. Token harcayan tek şey model; panel/seçim/ölçüm sıfır token.
2. En fazla 3 paralel işçi, en fazla 3 tur, kanıtsız "bitti" yok (kabul komutu).
3. Hiçbir şey GitHub'a gönderilmez (kullanıcı istemedikçe). Commit yerel.
4. Upstream dosyasına dokunan her yama `PATCHES.md`'ye dosya adıyla yazılır; mümkünse yeni dosya + küçük kanca
   (`// orkesterHAN` işaretli) tercih edilir — aylık rebase'i kolaylaştırır (GUNCELLEME.md).
