# PATCHES — orkesterHAN yamaları

> Proje geliştirme sırasında "Orkestra" adını taşıyordu; 1.0.0 ile görünen ad **orkesterHAN** oldu (§18). Aşağıdaki bölümler
> o dönemin adıyla yazıldı. İç kimlikler (`~/.orkestra`, `ORKESTRA_*`, port 3101, `dev.orkestra.desktop`) değişmedi.

Orkestra, Untrivial-ai/agent-orchestrator'ın (Apache-2.0) yerel bir fork'udur.
Bu fork'un upstream'le ilişkisi yoktur ve upstream tarafından onaylanmamıştır. LICENSE dosyası olduğu gibi korunur.
Upstream'de NOTICE dosyası yoktur; atıf ve değişiklik notu kökteki NOTICE dosyasındadır. Aşağıdaki dosyalar upstream `e1c3c706e` üzerinde değiştirildi.

## 1. Ayrı dizin ve port (kurulu AO ile çakışmasın)
- Varsayılan durum dizini `~/.ao` yerine `~/.orkestra`: `backend/internal/config/config.go`,
  `adapters/runtime/conpty/ptyregistry/registry.go`, `cli/dev.go`, `service/usage/collector.go`,
  `service/importer/importer.go`, `service/project/service.go`, `session_manager/manager.go`;
  frontend `src/main.ts`, `src/main/{import-folder-scan,remotes-main,telemetry-policy-file}.ts`,
  `src/shared/{daemon-discovery,daemon-launch,telemetry}.ts`.
- Varsayılan port 3001 → 3101 (dev için 3002 → 3102): `config.go`, `preview/entry.go`,
  `src/shared/daemon-attach.ts`, `src/renderer/lib/api-client.ts`, `src/main.ts`.
- Named pipe adları run-file dizininden türetilir. Yalnız son dizin adı yetmez: `~/.ao/dev` ve `~/.orkestra/dev`
  ikisi de `ao-supervise-dev` verirdi. Bu yüzden `.ao` dışındaki noktalı üst dizin de ada katılır
  (`ao-supervise--orkestra`, dev: `ao-supervise--orkestra-dev`, `ao-browser--orkestra-dev`). Bkz. §12 D4.
- `AO_DATA_DIR`, `AO_RUN_FILE`, `AO_PORT` ortam değişkenleri hâlâ önceliklidir. Kurulu AO oturumunun içinden
  çalıştırırken bu `AO_*` değişkenleri temizlenmelidir (bkz. `scripts/orkestra.sh`).

## 2. Telemetri varsayılan kapalı
- `src/main.ts`: `AO_TELEMETRY_EVENTS` ve `AO_TELEMETRY_REMOTE` değişkenlerinin varsayılanı `off`.
- `src/shared/telemetry.ts`: renderer telemetrisi varsayılan olarak kapalı.
- `src/shared/posthog-config.ts` ve `src/shared/sentry-config.ts`: yerleşik PostHog anahtarı ve Sentry DSN kaldırıldı.
- Backend'de telemetri zaten varsayılan olarak kapalı; bu tarafta değişiklik yok.

## 3. Upstream'e güncelleme yok
- `src/main.ts`: auto-updater ve `desktop-version-floor` kontrolü yalnız `ORKESTRA_UPSTREAM_UPDATES=on` olduğunda çalışır.
- `backend/internal/cli/start.go`: `ao start` uygulamayı bulamazsa hata verir; indirme alt sistemi (`fetchApp*`,
  `download`, `releaseRepo`) env ne olursa olsun tamamen silindi. Kurulum yolu `Programs/Orkestra/orkestra.exe`.
- Ayrıntı ve O3 kapsamı: §12.

## 4. Marka: Orkestra
- `frontend/package.json` ve `package-lock.json`: ad `orkestra`, productName ve author `Orkestra`.
- `frontend/forge.config.ts`: exe adı `orkestra`, appId `dev.orkestra.desktop` (NSIS kurulumu AO'nunkini ezmez),
  productName `Orkestra`, updater önbelleği `orkestra-updater`.
- Deep-link protokolü `ao-app` → `orkestra-app` (`src/main.ts`, `src/main/cloud-auth.ts`, `open-folder-arg.ts`, forge).
- `src/**` içindeki "Agent Orchestrator" metinleri, `index.html` başlığı, AppUserModelId ve i18n JSON'larındaki
  "AO"/"Agent Orchestrator" ifadeleri `Orkestra` oldu. `src/docs/` dokunulmadı.
- Logo ve ikonlar yeniden çizildi (dosya adları aynı kaldı): `assets/ao-logo.svg|png`,
  `frontend/assets/{ao-logo.svg,icon.ico,icon.png,icon.icns,trayIconTemplate*.png}`,
  `frontend/src/renderer/assets/ao-logo.{svg,png}`.
- CLI `ao --help` başlığı Orkestra oldu (`cli/root.go`).
- Bilerek bırakılanlar (A11 rebase'ini kolaylaştırmak için): Go modül yolu, iç `ao` komut adı, ajan sistem prompt'ları,
  `AO_*` ortam değişkeni adları ve bazı CLI yardım metinlerindeki "AO".

## 5. Testler
- `config_test.go`, `ptyregistry_test.go`, `start_test.go` yeni varsayılanlara göre güncellendi.
- Yamalardan bağımsız, Windows'ta önceden var olan hatalar:
  - `service/usage` içindeki continuation testleri (JSON içindeki Windows yolu).
  - `cli` içindeki `TestBrowserRequiresSessionAndValidWait` (ortamdan sızan `AO_*` değişkenleri).

## 6. A6 — Hesap modülü çekirdekte (Codex slotları)
Yeni dosyalar (upstream'de karşılığı yok):
- `backend/internal/service/codexslots/` — slot kaydı (`~/.codex`, `~/.codex-2`, `~/.codex-3`; `ORKESTRA_CODEX_SLOTS="1=yol,2=yol"` ile değiştirilir, `off` kapatır),
  `codex app-server` `account/rateLimits/read` ile kota okuma (60 sn önbellek), en boş slot seçimi (`Pick`),
  "out of credits"/429/usage limit = dolu, bellekte kuyruk (sıfırlanma + 30 sn'de yeniden spawn; geçici hatada 30 sn→30 dk geri çekilme).
- `backend/internal/storage/sqlite/migrations/0167_orkestra_session_codex_slots.sql` + `store/orkestra_codex_slot_store.go` —
  oturum → slot/CODEX_HOME kaydı; `sessions` tablosuna dokunmamak için ayrı tablo. **Rebase notu:** upstream 0167 kullanırsa bizimki yeniden numaralandırılır.
- `backend/internal/session_manager/orkestra_codex_slots.go`, `service/session/orkestra_codex_slots.go`,
  `httpd/controllers/orkestra_codex_slots.go`, `daemon/orkestra_codex_slots.go`, `service/agent/orkestra_codex_switch.go` (+ testler).

Değiştirilen çekirdek dosyalar (küçük kancalar):
- `ports/session.go`: `SpawnConfig.CodexSlot`.
- `session_manager/manager.go`: `Manager.orkestra` alanı; `Spawn()` içinde kalıcı durumdan önce slot seçimi ve kayıt;
  `runtimeEnv()` içinde oturumun slotu `CODEX_HOME` olur (spawn, restore, chat, ajan geçişi hepsi buradan geçer).
- `service/session/service.go`: `toSpawnAPIError` içinde slot hataları (`CODEX_SLOTS_EXHAUSTED` 429, `CODEX_SLOT_INVALID`, `CODEX_SLOT_NOT_SIGNED_IN`).
- `httpd/controllers/dto.go` (`codexSlot` isteği, `queued` yanıtı), `controllers/sessions.go` (dolu slotta 202 + kuyruk),
  `httpd/api.go` (`GET /api/v1/codex-slots`), `apispec/specgen/build.go` + `openapi.yaml`, `frontend/src/api/schema.ts` (üretilmiş).
- `daemon/daemon.go`: registry + kuyruk bağlama.
- `cli/spawn.go`: `ao spawn --slot auto|1|2|3`; kuyruğa alınınca bilgi satırı.
- `service/agent/codex_account_service.go`: AO'nun global Codex hesap geçişi (`~/.codex/auth.json` kopyası) kapalı;
  `ORKESTRA_CODEX_GLOBAL_SWITCH=on` ile açılır.
- Testler: `storage/sqlite/migrate_burned_versions_test.go` (0167 defterde), `migrate_deepseek_harness_test.go` (sürüm ≥ 166).

Davranış: `harness=codex` ve `--slot` yoksa otomatik seçim; proje env'i `CODEX_HOME` sabitliyorsa ve `--slot` verilmemişse proje değeri korunur.
Bilinen sınır: kuyruk daemon belleğinde; daemon yeniden başlarsa bekleyen işler düşer.
- `GET /api/v1/codex-slots` yanıtı A7 panel sözleşmesine uyar: `{"slots":[{"slot","codexHome","account","planType","exhausted","error","primary":{"usedPercent","windowMinutes","resetsAt"},"secondary":{...}}],"queue":[...]}`
  (ek alanlar: `loggedIn`, `known`, `usedPercent`, `resetsAt`, `checkedAt`). `account` e-postası app-server `account/read` (token yenilemesiz) ile okunur.
- Dolu slotun bekleme saati yalnız %100 olan pencerenin sıfırlanmasıdır (ör. 5 saatlik pencere); dolu olmayan haftalık pencere beklenmez.

## 7. A7 — Kullanım paneli
- Yeni (çekirdek dışı): `backend/internal/service/ccusage/` (ccusage.exe'yi npx önbelleğinden bulur,
  `ORKESTRA_CCUSAGE_BIN` önceliklidir; `<agent> daily --since <7 gün> --offline --json`; kaynaklar claude +
  `CODEX_HOME` = `~/.codex`, `~/.codex-2`, `~/.codex-3`; paralel koşar, sonuç 5 dk önbellek, `?refresh=true` atlar),
  `controllers/usage_ccusage.go` (+test).
- Çekirdek yamaları (küçük, `// Orkestra A7` işaretli): `controllers/usage.go` (`Ccusage` alanı + `GET /usage/ccusage`),
  `httpd/api.go` (`APIDeps.Ccusage`), `daemon/daemon.go` (`ccusagesvc.New()`), `apispec/specgen/build.go`
  (`getCcusageReport`). Üretilen: `apispec/openapi.yaml`, frontend `src/api/schema.ts`.
- Frontend: yeni `routes/_shell.usage.tsx`, `components/UsageView.tsx`, `hooks/useCcusageReport.ts`,
  `hooks/useCodexSlots.ts` (+test; A6'nın `GET /api/v1/codex-slots` ucunu tipsiz okur, 404/405/501 → boş durum).
  Yamalı: `components/Sidebar.tsx` (Kullanım girişi), `components/ShellTopbar.tsx` (başlık), `routeTree.gen.ts`
  (üretilen), 8 i18n JSON'a `usage.*` anahtarları (İngilizce metin).
- Upstream'deki `vite.renderer.config.ts` dev proxy'si hâlâ 3001'e bakar; tarayıcı önizlemesinde
  `AO_DEV_API_TARGET` ve `VITE_AO_API_BASE_URL` verilmelidir (dokunulmadı).
- Windows'ta önceden var olan, A7'den bağımsız hatalar: `controllers` (`TestListDirsRejectsRelativeAndMissingPaths`,
  `TestBridgeStatusConcurrentSecurePairing`, `TestProjectsAPI_Clone`), `daemon`
  (`TestStabilizeWorkingDirectoryChdirsToDataDir`, `TestWiring_StartSessionSpawnsScratchWithoutGitRepo`),
  frontend tam vitest'te 46 dosya / 216 test (macOS imzalama/updater betikleri, Windows yol farkları ve marka
  yamasından kalan "AO" metin beklentileri; örn. `Sidebar.test.tsx`, `i18n/instance.test.ts`). A7'nin dokunduğu
  `ShellTopbar`, `router`, i18n kapsama ve `useCodexSlots` testleri yeşil.

## 8. A8 — Playbook ve kapı çekirdekte
Yeni paket (çekirdek yaması değil, eklenti): `backend/internal/service/playbook/` — ayrıştırıcı (A4 biçimi + `[P]`,
`bagimli:`, `oncelik:`, HITL), deterministik `Next`/`Dispatch` (öncelik > az bağımlılık > sıra; `[P]` en çok 3 işçi),
her madde için ayrık worktree + işçi turu (`claude -p` / `codex exec`) + kabul komutu kapısı, en çok 3 tur (claude'da
düzeltme turu aynı oturuma `--resume` ile gider), takılma dedektörü (aynı hata 2 kez → dur), başarılı maddede
`refs/orkestra/checkpoints/<run>/<n>` + commit, başarısızlıkta worktree checkpoint'e reset + silme, `defter.md` ve
"nerede kaldık" digest'i. Durum SQLite yerine `<veri>/playbooks/<run>/state.json`'da: upstream migration
numaralarına ve A6'nın migration'ına çakışmamak için.
Değişen çekirdek dosyalar:
- `backend/internal/daemon/daemon.go`: `playbooksvc` importu ve `APIDeps.Playbooks` bağlaması (2 satır).
- `backend/internal/httpd/api.go`: `Playbooks` bağımlılığı ve `PlaybooksController` kaydı.
- `backend/internal/httpd/controllers/playbooks.go` (yeni): `GET/POST /api/v1/playbook-runs`,
  `GET /api/v1/playbook-runs/{runId}`, `GET /api/v1/playbooks/next?path=`.
- `backend/internal/httpd/apispec/specgen/build.go`: `playbooks` etiketi, şema adları, `playbookOperations()`.
- Üretilenler: `backend/internal/httpd/apispec/openapi.yaml`, `frontend/src/api/schema.ts` (`npm run api`).
- `backend/internal/cli/playbook.go` (yeni) + `cli/root.go` kaydı: `ao playbook run|status|list|next`.
- `backend/internal/telemetrymeta/cli.go`: `ao playbook*` yolları sınıflandırma listesine eklendi.
- Önceden var olan Windows hataları (A8'den bağımsız, tabanda da var): `httpd/controllers` içinde
  `TestListDirsRejectsRelativeAndMissingPaths`, `TestBridgeStatusConcurrentSecurePairing`, `TestProjectsAPI_Clone`;
  `cli` içinde `TestSpawnCommand_MissingProjectContext`, `TestSpawnResolvesProjectFromCWD` (sızan `AO_*`).

## 9. Maskot (PLAN A10)
- Özgün 48 px piksel robot atlası `frontend/src/renderer/assets/mascot/atlas.png` (7 satır × 2–4 kare; kaynak betik
  `moduller/maskot/gen_atlas.py`). Yerleşim `components/Mascot/mascot-atlas.ts`.
- `components/Mascot/Mascot.tsx`: sprite + ekran yazısı (3×5 piksel font, SVG katmanı) + 3 buton (yeni görev, ses, bildirim).
  `MascotDock.tsx` sidebar footer'ının üstünde, sidebar açıkken görünür.
- Durum `lib/mascot-state.ts` + `hooks/useMascotState.ts` ile gerçek verilerden türetilir: çalışan işçi → çalışıyor (`n/slot`),
  işçi durdu → bitti (6 sn), `ci_failed`/başlatma hatası → hata, tüm Codex hesapları `exhausted` → kota (tooltip: sıfırlanma),
  okunmamış bildirim sayısı arttı → bildirim (6 sn), `stores/mascot-store.ts` `listening` → dinliyor, aksi hâlde boşta.
- Yeni görev `requestNewTask` (⌘N ile aynı kapsam), bildirim butonu `ui-store.requestNotificationCenter` →
  `NotificationCenter` panelini açar. Ses butonu A9 `voiceAvailable` açana kadar pasif.
- Ayarlar › Genel › "Show mascot" (`ui-store.mascotVisible`, localStorage `orkestra.mascotVisible`). 8 dilde i18n anahtarları.
- `dev:web` önizlemesinde `?mascot=<durum>` durumu sabitler (masaüstü uygulamada yok sayılır).
- Testler: `lib/mascot-state.test.ts`, `hooks/useMascotState.test.tsx`, `components/Mascot/Mascot.test.tsx`.

## 10. Birleştirme entegrasyonu (a6 + a7 + a8 + a10)
- A10 maskot "kota doldu" durumu A6 `/api/v1/codex-slots` verisinden gelir (`hooks/useMascotState.ts`, A7'nin `useCodexSlots` hook'u;
  hook'a `resetsAt`/`loggedIn` eklendi). Kimlik bilgisi olmayan slot sayılmaz; A6 yoksa AO hesap listesine düşer.
- A8 playbook codex işçileri A6 slot seçimini kullanır: `codexHome` verilmemişse her tur `codexslots.Resolve(auto|id)` ile en boş slot;
  tüm slotlar doluysa tur, sıfırlanmaya kadar bekler (`service/playbook/codex_slots.go`, `worker.go` `PickCodexHome`,
  `Options.CodexSlot`, `ao playbook run --slot`, API `codexSlot`). Daemon registry'yi playbook servisine verir.
- **Hata düzeltmesi (birleştirmede bulundu):** `frontend/src/shared/shell-env.ts` Windows kabuk probu artık UTF-8 çıktı üretiyor
  (PowerShell `[Console]::OutputEncoding = UTF8`, cmd `chcp 65001`). OEM kod sayfası (cp857) kullanıcı adındaki `ç`'yi bozuyordu;
  paketli uygulamanın daemon'u `mkdir C:\Users\ta�` ile çöküyordu. Test: `shell-env.test.ts`. Upstream'e önerilebilir.

## 11. Ses ile prompt (A9, yerel whisper.cpp)
- `backend/internal/service/voice`: daemon `whisper-server`'ı alt süreç olarak, ilk kullanımda, yalnız `127.0.0.1`
  ve rastgele boş portta başlatır; daemon kapanınca öldürür. Yollar `ORKESTRA_WHISPER_BIN` / `ORKESTRA_WHISPER_MODEL`;
  varsayılan `~/.orkestra/voice/bin/{cuda,cpu}/whisper-server.exe` ve `~/.orkestra/voice/models/ggml-large-v3-turbo.bin`
  (yalnız CPU ikilisi varsa `ggml-small.bin`). Dosyalar yoksa özellik kapalıdır, buton gri ve nedenini gösterir.
  whisper.cpp ANSI yol kullandığından model, kendi dizininden göreli adla verilir (`C:\Users\<kullanıcı>` sorunu).
- API: `GET /api/v1/voice` (durum), `POST /api/v1/voice/start` (başlat, `url` döndür). `controllers/voice.go`,
  `dto.go`, `api.go`, `daemon.go`, `apispec/specgen/build.go`, `openapi.yaml`, `frontend/src/api/schema.ts`.
- Frontend: `lib/voice-capture.ts` (MediaRecorder → 16 kHz mono WAV → `/inference`, `language=tr`; Ctrl+Space),
  `components/chat/VoiceButton.tsx`, `ChatComposer.tsx` (ataç yanına mikrofon), `ComposerEditor.tsx` (`insertText`).
  Metin imlece eklenir, otomatik gönderilmez. Ctrl+Space son odaklanan composer'a gider.
- Electron: `src/main/media-permission.ts` — shell oturumunda `media` izni yalnız güvenilen shell'e ve yalnız ses için;
  diğer izinler Electron varsayılanında kalır.
- Testler: `service/voice/*_test.go` (gerçek ikili için `ORKESTRA_VOICE_INTEGRATION=1`), `controllers/voice_test.go`,
  `voice-capture.test.ts`, `VoiceButton.test.tsx`, `media-permission.test.ts`, `e2e/voice-dictation.spec.ts`
  (sahte mikrofona gerçek Türkçe WAV; ikili/model/örnek yoksa atlanır).
- Örnek ses git'te yok: `~/.orkestra/voice/samples/iyi-gunler.wav`, Lingua Libre "LL-Q256 (tur)-ToprakM-iyi günler", CC BY 4.0.
- A9 × A10: composer ses butonu (`VoiceButton.tsx`) kayıt sırasında maskotu "dinliyor" yapar ve mikrofonu olan bir composer açıkken
  maskotun ses düğmesini etkinleştirir; maskotun mikrofon düğmesi `mascot-store.requestVoiceToggle` ile etkin composer'da dikteyi açar/kapatır.
- **Hata düzeltmesi (birleştirmede bulundu):** masaüstü uygulaması `AO_DATA_DIR=~/.orkestra/data` verdiğinde `StateDir` da
  `data` oluyordu; A9 ses servisi ikilileri `~/.orkestra/data/voice` altında arayıp "kullanılamaz" diyordu.
  `daemon/orkestra_paths.go` `orkestraHome()` → ses kökü her iki başlatmada da `~/.orkestra/voice` (+test).
- Maskot ekranı: ChatGPT maskotundan kalan "NULL" kaldırıldı. Ekran Türkçe kısa durum yazısı gösterir: HAZIR, ÇALIŞIYOR n/m (işçi/slot),
  BİTTİ, HATA, KOTA, DİNLİYOR, BİLDİRİM n. `components/Mascot/mascot-screen.ts`: Türkçe harfli 3×7 piksel yazı tipi (İ/Ö/Ü/Ğ üst, Ç/Ş alt işaret),
  ekrana sığmayan yazı kayar (+`mascot-screen.test.ts`).



## 12. Türkçe arayüz (varsayılan dil)
- Yeni: `frontend/src/renderer/i18n/tr.json` (en.json'un 2232 anahtarının tam çevirisi; teknik terimler — worktree,
  commit, PR, merge, daemon — yerinde bırakıldı). Çeviri yerel yapıldı, dış çeviri servisi kullanılmadı.
- `src/shared/ui-locale.ts`: `APP_LOCALES`'e `tr`; `DEFAULT_LOCALE = "tr"` (ilk açılış dili, `ui-settings.json`'daki
  kullanıcı seçimi her zaman önce gelir); yeni `FALLBACK_LOCALE = "en"` (eksik anahtar için i18next yedeği).
- `i18n/{messages,instance,locales,index}.ts`: `tr` kataloğu kaydı, `fallbackLng: FALLBACK_LOCALE`.
- `settings/GeneralSettingsSection.tsx`: dil listesine "Türkçe"; 9 dil JSON'una `settings.language.tr`.
- `stores/locale-store.ts`: açılışta i18n örneğinin geçerli dilini uygular (üretimde `DEFAULT_LOCALE`), böylece
  testlerin sabitlediği İngilizce ezilmez.
- `renderer/test/setup.ts`: testler İngilizce kaynak metne göre yazıldığı için dil `en`e sabitlenir, köprü `en` döner.
- Testler: `shared/ui-locale.test.ts`, `main/ui-settings.test.ts`, `i18n/instance.test.ts` (tr etiketi, tr çoğul
  durumu, varsayılan tr), `stores/locale-store.test.ts` (ayar okunamazsa Türkçe).


## 12. Playbook düzeltmeleri (inceleme-raporu Y1, Y2, O1, O5, O6)
- Y2 — Windows'ta süreç ağacı: `service/playbook/proc.go` `prepare(cmd)`; iptal/zaman aşımında `cmd.Cancel` = `taskkill /T /F /PID`
  (Unix: süreç grubu + `kill(-pgid)`), `WaitDelay` 5 sn. İşçi (`codex.cmd`→node), kabul komutu ve git çağrıları bunu kullanır.
  `hide_*.go` → `proc_*.go`. Test: `proc_test.go` (torun süreç ölüyor, `Run` hemen dönüyor).
- Y1 — Kullanıcı dizini korunur: `runner.go` birleştirmeyi koşuya ait entegrasyon worktree'sinde (`<veri>/playbooks/<run>/wt/_entegre`)
  yapar; cherry-pick, işaretleme, defter commit'i ve tüm `reset --hard` orada. Kullanıcı dizinine yalnız `merge --ff-only` ile
  ve yalnız HEAD'i koşunun bıraktığı yerdeyse aktarılır; aktarılamazsa `Run.Unsynced` + digest'te `git merge --ff-only <sha>`.
  Test: `runner_test.go` (koşu sırasında kullanıcı düzenlemesi/commit'i).
- O1 — Paralel maddeler birleşik kabulden geçer: madde, dağıtıldığından beri başka maddeler birleştiyse cherry-pick sonrası
  kendi ve o maddelerin kabul komutları entegrasyon ağacında yeniden koşar; kırmızıysa geri alınır, madde `failed`.
  Test: `TestParallelTasksAreGatedCombined`.
- O5 — Kapanışta bekleme: `daemon.go` kapanışta `playbookSvc.StopAll(30 sn)` çağırır (koşular iptal, geri alma + defter commit'i
  beklenir). Açılışta `running` kalmış koşuların `wt/` dizini silinir ve hedef depoda `git worktree prune` çalışır.
  Test: `cancel_test.go` (`TestStopAllWaitsForRollback`, `TestLoadCleansInterruptedWorktrees`).
- O6 — Durdurma: `Service.Cancel` (run başına `context.WithCancel`), `POST /api/v1/playbook-runs/{runId}/cancel` (202; çalışmıyorsa
  409 `PLAYBOOK_RUN_NOT_RUNNING`), `ao playbook cancel <run-id>`. Koşu `interrupted` / "kullanıcı durdurdu" ile biter; işaretli
  maddeler kalır. `PlaybookRunResponse.unsynced` eklendi. `openapi.yaml`, `schema.ts`, `telemetrymeta/cli.go` güncellendi.
  Test: `TestCancelStopsRunningPlaybook`, `controllers/playbooks_test.go`, `cli/playbook_test.go`.


## 12. Kredi bitti algılama (codex slotları)
- Sorun: team workspace'i kredisi biten slot, `account/rateLimits/read`'de sağlıklı görünüyor. 2026-09-30'da slot1
  (team) ile çalışan slot2 (plus) okundu: ikisinde de `credits.hasCredits=false`, `rateLimitReachedType=null`,
  `ordinaryUsageAllowed=true`, kullanım düşük. Protokolde kredi/entitlement bilgisi bu durumu ayırt etmiyor.
- Çözüm: kredi bilgisi gerçek bir turun sağlayıcı hatasından öğrenilir. `service/codexslots/credits.go`:
  `ClassifyProviderError` (out of credits / 402 / entitlement / `*_credits_depleted` → `credits`; 429 / usage limit →
  `quota`), `ReportProviderError`/`ReportHomeError`/`ClearProviderError`. İşaret `<veri>/codex-slots.json`'a yazılır
  (daemon yeniden başlasa da kalır). Sıfırlanma bilinmiyorsa slot 6 saat (`CreditRetry`) atlanır, sonra gerçek bir
  turla yeniden denenir. Pick işaretli slotu atlar. Quota'da `exhaustedReason` var, `error` = `exhausted: credits — <sağlayıcı metni>`.
- Kancalar: `service/chat/orkestra_codex_errors.go` (yeni) + `service/chat/controller.go` (1 satır, `project()`
  döngüsünde projekte edilen codex hata olayları); `daemon/orkestra_codex_slots.go` `wireCodexSlotCredits`
  (oturum → slot eşlemesi `GetSessionCodexSlot`) + `daemon/daemon.go` (1 satır). Playbook codex işçisi
  (`service/playbook/worker.go`, `service.go`): cevapsız biten turda `--json` hata satırları sınıflandırılır, slot
  işaretlenir, tur başka slotla en çok 3 kez tekrarlanır. Quota okumasının kendisi kredi hatası verirse o da kalıcı işaretlenir.
- API: `CodexSlotView.exhaustedReason` (`controllers/orkestra_codex_slots.go`); üretilenler `openapi.yaml`, `schema.ts`.
- Panel: `UsageView.tsx` `ExhaustedBadge` (kırmızı `Badge variant="error"`; "Out of credits" / "Quota full", title'da yeniden
  deneme saati), `useCodexSlots.ts` `exhaustedReason`; 8 i18n JSON'a `usage.slots.exhaustedCredits|exhaustedQuota|retryAt`.
- Sınır: TUI (terminal) modundaki codex oturumlarının hataları ayrıştırılmıyor; yalnız Chat modu ve playbook işçileri.
- Testler: `codexslots/credits_test.go`, `chat/orkestra_codex_errors_test.go`, `playbook/codex_errors_test.go`,
  `controllers/orkestra_codex_slots_test.go`, `UsageView.exhausted.test.tsx`, `useCodexSlots.test.ts`.

## 13. İnceleme düzeltmeleri (inceleme-raporu.md: Y3, O2, O4, D2, D5, D6)
- **Y3** Kuyruğa alınan spawn artık hata sayılmıyor: `lib/codex-queue.ts` (`queuedSpawnNotice`), `routes/_shell.tsx`
  (orkestratör 202 + `queued` → bilgi toast'u, yeniden deneme banner'ı yok), `components/TaskComposer.tsx` (tek başına görev).
  `codexslots.Queue.Enqueue` aynı proje/tür/harness/ad/issue/üst oturum/prompt için bekleyen girdiyi döndürür, ikinci
  oturum kuyruğa girmez. Yeni uç `DELETE /api/v1/codex-slots/queue/{queueId}` (204 / 404 / 409), `controllers/orkestra_codex_slots.go`,
  `specgen/build.go`. i18n: `codexQueue.queuedTitle|queuedBody` (8 JSON, İngilizce metin).
- **O2** `Registry.Pick` yumuşak rezervasyon tutar: son 3 dk'da seçilen slota seçim başına +15 puan (`ReservationWindow`,
  `PickPenalty`); art arda 3 spawn yakın slotlara dağılır, çok boş slot yine kazanır. Aynı slotun eşzamanlı kota okumaları
  tek app-server okumasında birleşir (singleflight).
- **O4** `0167_orkestra_session_codex_slots.sql` → `9001_orkestra_session_codex_slots.sql`: Orkestra migration'ları 9000+
  aralığında. `CREATE TABLE IF NOT EXISTS`; tablo önceden varsa (eski 0167'yi uygulamış DB) goose'taki 167 kaydı silinir,
  böylece upstream'in ileride ekleyeceği 0167 `WithAllowMissing` ile uygulanır. Taze DB'de 167'ye dokunulmaz.
  `migrate_burned_versions_test.go` ledger'ı 9001'e güncellendi. Test: `storage/sqlite/orkestra_migration_test.go`.
- **D2** `Queue.Cancel` artık `error` döndürür; spawn denenirken (`running`) `ErrQueuedRunning` → iptal edilmez, açılan
  oturum bildirilir. `QueuedSpawn.Running` API'de görünür.
- **D5** ccusage kaynakları `codexslots.DefaultSlots(home, getenv)` ile üretilir (`ORKESTRA_CODEX_SLOTS`'a uyar), ad `s<slot id>`.
- **D6** `Registry.List` slotları paralel okur; `Pick` okumaları 15 sn ile sınırlar. Yanıt vermeyen slot son bilinen
  değerini (`error: stale: …`) korur, hiç okunmamışsa bilinen slotların arkasına düşer.
- Testler: `codexslots/review_test.go`, `queue_test.go` (D2, Y3), `controllers/orkestra_codex_slots_test.go` (DELETE ucu),
  `ccusage/sources_test.go`, `lib/codex-queue.test.ts`.
- Bu dalda da görülen, tabanda (`birlesik`) aynen düşen Windows testleri: `session_manager` (handoff/interface transition/
  spawn PATH, 10 test), `daemon` (`TestStabilizeWorkingDirectoryChdirsToDataDir`, `TestWiring_StartSessionSpawnsScratchWithoutGitRepo`),
  `controllers` (3 test, §7).
- Birleştirme (tr + pbfix + kredi): kredi'nin 5 yeni anahtarı `tr.json`'a Türkçe eklendi; daemon `orkestra_codex_slots.go`'da pbfix
  kapanış zaman aşımı ile kredi-bitti kablolaması birlikte tutuldu; A5 markasından kalan eski "AO" beklentisi `instance.test.ts`'te düzeltildi.


## 12. İnceleme düzeltmeleri (inceleme-raporu.md)
- D1 whisper kilidi: `service/voice` model yüklemesini kilit dışında yapar; eşzamanlı `Start` çağrıları tek başlatmayı
  bir kanal üzerinden paylaşır, `Status` beklemez ve `starting` döner (DTO/`openapi.yaml`/`schema.ts`). Başlatma, isteğin değil
  servisin bağlamıyla sürer; bir çağıranın vazgeçmesi başlatmayı bozmaz, `Close` bekleyenleri serbest bırakır.
- D3 UTF-8 akış çözümü: `src/main/utf8-stream.ts` (`StringDecoder`). Kabuk env probu ve daemon stdout/stderr parçaları artık
  sınırda bölünen çok baytlı karakteri (ör. `C:\Users\koç` içindeki `ç`) bozmadan çözülür (`main.ts`).
- D4 dev pipe adları: tek kural `backend/internal/runfile/pipename.go` (`PipeSuffix`), supervisor ve browserruntime
  `listen_windows.go` bunu kullanır; Electron tarafında aynısı `src/main/supervisor-pipe.ts`. Kurulu AO'nun
  (`~/.ao`, `~/.ao/dev`) pipe adları değişmez; Orkestra dev artık `--orkestra-dev` son ekini alır.
- O3 upstream istekleri: tek kapı `ORKESTRA_UPSTREAM_UPDATES=on` (`src/shared/upstream-updates.ts`, Go: `config/upstream.go`).
  Kapalıyken `featureBuilds:*` ve `updates:check|returnHome|download|install` IPC'leri hiçbir şey yapmaz, auto-updater ve
  sürüm tabanı çalışmaz, Ayarlar'da Güncellemeler bölümü gizlenir (`updates:isEnabled`, `useUpstreamUpdatesEnabled`).
  `DEFAULT_RELEASE_REPO` / feature-builds varsayılanı upstream değil `orkestra-local/orkestra-unpublished`.
  Fiyat kataloğu upstream `raw.githubusercontent.com` yerine daemon'a gömülü kopyadan gelir
  (`pricing/bundled`, `pricing/catalog/v1` ile birebir; sapma testi var; `.gitattributes` LF). `ao start` hiç indirmez.
  Kalan, bilerek dokunulmayan GitHub trafiği: kullanıcının kendi GitHub girişi (`provider-auth-flow`, PAT/depo listesi).

## 13. Arayüz cilası (cila)
- `tr` dalı cila'ya birleştirildi (yeni metinler Türkçe; tr.json iki dalda çakışmasın).
- Logo: `frontend/assets/orkestra-logo.svg` (koyu karo, maskot turuncusu "O" halkası + üç paralel işçi çubuğu);
  `Sidebar.tsx` ve `DaemonStartupLoader.tsx` bunu kullanır. QR kodu ve upstream `ao-logo.svg` değişmedi.
- Koyu tema varsayılan: `lib/theme.ts` `DEFAULT_THEME_PREFERENCE = "dark"`; kayıtlı kullanıcı seçimi önce gelir.
- Ana ekran (`HomePage.tsx`): logo + saate göre Türkçe karşılama ("Günaydın / İyi günler / İyi akşamlar / İyi geceler"),
  hızlı eylemler, "Hesaplar ve kota" özeti (slot başına kalan kota çubuğu, Kullanım'a bağlantı). Upstream deposuna
  giden "Bize yıldız verin" bağlantısı kaldırıldı.
- Kullanım (`UsageView.tsx`): üstte 3 özet kartı (bugün, son 7 gün, uygun slot), slot kartlarında kalan kotayı gösteren
  renkli çubuklar (`components/usage/QuotaMeter.tsx`: >%30 success, %11–30 warning, ≤%10 destructive — yalnız durum
  token'ları), okunamayan slot için kısa etiket + kırpılmış hata, ccusage ve oturum tablolarında nötr 7 günlük pay
  mini grafikleri. Çift başlık kaldırıldı.
- Oturum bulunamadı boş durumu (`SessionView.tsx`): monospace yazı yerine pano/arşivle aynı ikon + metin düzeni.
- i18n: 17 yeni anahtar; en/tr çevirili, diğer 8 dil İngilizce (kapsama testi her anahtarı her dilde istiyor).
- Testler: `UsageView.test.tsx` (özet, ton, hata), `_shell-index-home.test.tsx` (karşılama, kota özeti),
  `lib/theme.test.ts` (varsayılan koyu). Maskot bileşeni ve codexslots backend'ine dokunulmadı.
- **cila sonrası kontroller (birleştirme):**
  - Codex playbook işçileri Windows'ta dosya yazamıyordu: `--ignore-user-config` kullanıcı `[windows] sandbox="elevated"` ayarını da düşürüyor,
    codex workspace-write'ı salt okunur çalıştırıyordu. `service/playbook/codex_slots.go` `codexWindowsSandboxArgs` bu ayarı geri verir
    (`ORKESTRA_CODEX_WINDOWS_SANDBOX`, `off` kapatır) (+test; canlı: `--engine codex` tek madde YEŞİL).
  - Kredisi/kotası biten slot ana ekran kota özetinde gri "okunamadı" yerine kırmızı "Kredi bitti/Kota dolu" gösterir
    (kredi `error`'a "exhausted: credits" yazıyordu); Kullanım kartında aynı slot için yanıltıcı okuma hatası satırı gizlendi (+test).


## 14. Masaüstü maskot widget'ı ve onaylı ses balonu
- Yeni: `src/main/mascot-widget.ts` (çerçevesiz, şeffaf, `skipTaskbar` `BrowserWindow`; aynı renderer'ı `?widget=mascot` ile yükler),
  `mascot-widget-geometry.ts` (çoklu monitörde ekrana kenetleme, sağ-alt köşeye sabit büyüme), `mascot-widget-prefs.ts`
  (`<veri>/mascot-widget.json`: açık, her zaman üstte, konum), `push-to-talk.ts`, `src/shared/mascot-widget.ts` (IPC sözleşmesi).
- Sürükleme `-webkit-app-region: drag` (maskot görseli); `move` olayında konum kaydı (300 ms). DPI yuvarlaması kaymasın diye
  kompakt durumda gerçek sol-üst köşe saklanır. Monitör çıkınca/çözünürlük değişince pencere en yakın ekrana çekilir.
- Tepsi (Windows; macOS dev tepsisi varsa ona dokunmaz): Maskotu göster, Her zaman üstte, Orkestra'yı aç, Çık. Widget açıkken
  ana pencere kapanınca uygulama tepside yaşar; widget kapalıysa eskisi gibi çıkar (`main.ts` `closed` kancası).
- Bas-konuş: Ctrl+Alt+Space. Basılı tutma için `uiohook-napi` 1.5.5 (MIT, N-API ön-derlemeli): `vite.main.config.ts` external,
  `forge.config.ts` paket listesine `uiohook-napi` + `node-gyp-build`, `rebuildConfig.ignoreModules`. Modül yüklenemezse
  `globalShortcut` ile aç/kapa; o da olmazsa kapalı.
- Renderer: `main.tsx` widget penceresinde `components/Mascot/mascot-widget-root.tsx`'i çizer; `MascotWidget.tsx`,
  `SpeechBubble.tsx` (Kopyala, Düzenle, Sil, Gönder, hedef seçimi, geçmiş), `hooks/useWidgetVoice.ts` (A9 whisper),
  `lib/speech-history.ts` (son 20, localStorage), `lib/mascot-send.ts` (oturuma `/send` ya da `POST /sessions` yeni görev).
  Metin **yalnız Gönder düğmesiyle** gider. Widget daemon durumunu yoklar (ana pencere push'u yalnız shell'e gider).
- `main.ts`: medya izni widget webContents'ine de verilir (yalnız ses); `before-quit`'te widget kapatılır.
  `preload.ts` `mascotWidget` köprüsü; `lib/bridge.ts` ve `test/setup.ts` yedekleri. Ayarlar › Genel: "Masaüstü maskotu",
  "her zaman üstte" (`components/settings/DesktopMascotRows.tsx`). 9 dilde i18n anahtarları.
- Testler: `src/main/mascot-widget.test.ts` (kenetleme, kalıcı konum, bas-konuş), `components/Mascot/MascotWidget.test.tsx`
  (Türkçe dikte balonda düzenlenebilir; Gönder'e basılana kadar `send`/`fetch` çağrılmaz; geçmiş ve Sil; 20 sınırı).
- Elle doğrulandı (dev Electron, ayrı `AO_DATA_DIR`): OS faresiyle sürükleme → kapat/aç aynı yer; gerçek Ctrl+Alt+Space ve
  gerçek whisper ile sahte mikrofondan Türkçe WAV balonda metin oldu, hiçbir şey gönderilmedi.
- widget birleştirmesi sonrası: `DesktopMascotRows` köprüde `mascotWidget` yoksa (tarayıcı modu, kısmi test köprüsü) çökmez —
  GlobalSettingsForm testlerinin 41'i bu yüzden kırmızıydı. Ana ekran kota testi yeni "Kota dolu/Kredi bitti" metnine güncellendi.

## 15. Son düzeltmeler (2026-10-01)
- `kurallar` dalı birleşti: playbook işçi özeti ADHD rapor biçiminde (`service/playbook/worker.go`).
- Codex Windows sandbox: `service/playbook/codex_slots.go` `codexWindowsSandboxArgs(goos, codexHome, getenv)` sabit
  `elevated` yerine slotun `config.toml` `[windows] sandbox` değerini geçirir (`elevated|unelevated`; dosya/anahtar yok,
  TOML bozuk ya da bilinmeyen değer → `unelevated`; slot yoksa `CODEX_HOME`, o da yoksa `~/.codex`). `ORKESTRA_CODEX_WINDOWS_SANDBOX`
  önceliği ve `off` korunur. `worker.go` slotu verir. Test: `codex_slots_test.go`.
- Ses ısıtma: `service/voice/service.go` `Preload` (daemon açılışında arka planda; `ORKESTRA_VOICE_PRELOAD=off` tembel başlatmaya
  döner) ve `warm` (dinlemeye başlayınca 1 sn sessiz 16 kHz WAV ile bir `/inference`; bitene kadar `Starting=true`, URL verilmez).
  `daemon/daemon.go` 1 satır. Ölçüm (GTX 1650, large-v3-turbo): ısıtma 50,6 sn, ardından ilk dikte 6,7 sn (önce ~80 sn).
  Test: `service_test.go` (ısıtma isteği, preload durumu, off), `integration_test.go` (gerçek ikili; ilk dikte < 10 sn).
- Renderer: `hooks/useVoiceReadiness.ts` (hazır = çalışıyor + URL; hazırlanıyorken 1,5 sn'de bir yoklama). `VoiceButton.tsx` ve
  `useWidgetVoice.ts` sunucu hazır değilken kayıt almaz, "Ses hazırlanıyor…" gösterir (başlatma yoksa bir kez tetikler);
  `mascot-store.voiceAvailable` yalnız hazırken true, bu yüzden maskot "dinliyor" yalnız hazırken. Widget'ta ses düğmesi
  hazırlanırken balonu açıp durumu gösterir. i18n: `chat.voice.preparing` (9 dil). Testler: `VoiceButton.test.tsx`, `MascotWidget.test.tsx`.
- Belgeler: `docs/orkestra/{KULLANIM,GELISTIRICI,GUNCELLEME,SORUN-GIDERME}.md`, kök `README.md` başında Orkestra bölümü.

## 16. Test bulguları düzeltmeleri — ses ve maskot (fix1, 2026-10-01)
Kaynak: `orkestra-test.md` (0.13.0 sistem testi). Her madde düzeltme öncesi kırmızı, sonrası yeşil testle.
- **O7 whisper yetimi:** `internal/process/job_{windows,other}.go` `KillWithParent(cmd)` — çocuk süreç
  `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` iş nesnesine alınır, tek tutamak daemon'da; daemon zorla öldürülse de OS çocuğu kapatır.
  Yalnız `service/voice` whisper-server'ı kullanır (işçiler/chat-host bilinçli olarak daemon'dan bağımsız kalır). Linux: no-op
  (`ORKESTRA-TODO`). Test: `job_windows_test.go` (yardımcı ana süreç öldürülür, torun 10 sn içinde ölmeli).
- **H1 ısınmada dikte:** `MascotWidget.tsx` mikrofonu `starting` iken pasif (`voiceLabel` = "Ses hazırlanıyor…"); tembel modda
  (`PRELOAD=off`, henüz başlamamış) tık başlatmayı tetikler. `lib/voice-capture.ts` `MAX_RECORDING_MS`/`TRANSCRIBE_TIMEOUT_MS`
  (60 sn) + `VOICE_TIMEOUT_ERROR`; `hooks/useVoiceReadiness.ts` `useRecordingLimit`, `voiceErrorReason` (widget + `VoiceButton`).
  Widget kısayol aboneliği tek sefer, en son işleyiciyi ref'ten çağırır (eski kapanış dikteyi yutuyordu).
  Testler: `useVoiceReadiness.test.ts`, `voice-capture.test.ts` (asılı /inference), `MascotWidget.test.tsx`.
- **D1 ana maskot mikrofonu:** `Mascot.tsx` `voiceLabel` (neden) ve pasif düğmede de ipucu (`pointer-events-none` kalktı).
  `MascotDock.tsx` `useVoiceStatusQuery` ile `/api/v1/voice` okur; sohbet kutusu yoksa `aoBridge.mascotWidget.dictate()` →
  yeni IPC `mascotWidget:dictate` (yalnız güvenilen kabuk; `main.ts` `isTrustedShell`) → widget'a "toggle". Test: `MascotDock.test.tsx`.
- **O7/D2 maskot durumu:** `lib/mascot-state.ts` yeni `waiting` durumu ("BEKLİYOR"; atlas bildirim satırı), `daemonDown`,
  `recentStartFailure`, `playbookWorking`. `hooks/useMascotState.ts`: `api-client` `subscribeApiDaemonStatus`/`getApiDaemonStatus`,
  `subscribeSpawnFailures` (POST `/sessions` ve `/orchestrators/delegate` 4xx/5xx, 429 hariç), `GET /api/v1/playbook-runs` (5 sn).
  Widget daemon yoklaması 15 → 5 sn. `lib/daemon-failure.ts`: `exited` için başlık "beklenmedik biçimde kapandı", `formatExitCode`
  (4294967295 → -1 (0xFFFFFFFF)). Sınır: CLI `spawn` senkron reddi satırı geri aldığı için arayüze ulaşmaz.
  Testler: `useMascotState.test.tsx`, `api-client.test.ts`, `daemon-failure.test.ts` (tabanda AO adıyla 8/8 kırmızıydı; Orkestra metinlerine güncellendi).
- **D5 widget tercihleri:** `mascot-widget-prefs.ts` kayıt hatasında geçici dosyayı siler, EPERM/EACCES/EBUSY'de yeniden adlandırmayı
  5 kez dener, `removeStaleMascotWidgetTemps` açılışta artıkları temizler. `mascot-widget.ts`: çıkış dışı `close` widget'ı yalnız
  oturum için gizler (`savedEnabled` korunur), kalıcı değişiklik günlüğe yazılır. Test: `mascot-widget-lifecycle.test.ts` (electron taklidi).
- i18n (9 dil): `chat.voice.timeout`, `mascot.voicePreparing`, `mascot.voiceToWidget`, `mascot.state.waiting`, `daemon.title.exited`,
  `daemon.message.exited`, `daemon.message.exitedSignal`.

## 17. Saha testi düzeltmeleri — çekirdek ve gizlilik (fix2, 2026-10-01)
Kaynak: saha test raporu (`orkestra-test.md`) (H2, H3, O1–O6, D3, D4, D5-i18n) ve `fayda-token-test.md` sorun 2.
- **H2** `frontend/src/main.ts`: açılıştaki `refreshGitHubOwners()` (`gh api user`, `user/memberships/orgs`) kaldırıldı; sahip listesi
  yalnız içe aktarmada GitHub deposu açılınca IPC ile istenir. Test: `src/main/orkestra-github-privacy.test.ts` (kaynak koruması).
- **H3** İçe aktarma: remote'suz klasörde "GitHub'da depo oluştur (isteğe bağlı)" anahtarı varsayılan kapalı (yerel kal); kapalıyken
  owner/avatar/ad uygunluğu çağrılmaz. `CreateProjectFlow.tsx` (`githubMode`, `withoutRemoteActions`), backend
  `service/importer/importer.go` `GitPreparationInput.LocalOnly` (remote eylemlerini atlar) + `openapi.yaml`/`schema.ts`.
  i18n: `createProject.createGitHubRepositoryOptional|keepLocalHelper` (9 dil). Testler: `importer/orkestra_local_import_test.go`,
  `CreateProjectFlow.test.tsx` (2 yeni; GitHub akışı testleri anahtarı açarak).
- **O1** `service/project/service.go` `defaultProjectID`: Türkçe harfler ASCII (ç→c ğ→g ı/İ→i ö→o ş→s ü→u), kalan geçersiz
  karakterler tek tire. Test: `orkestra_project_id_test.go`.
- **O2** `gitdefault/resolver.go`: remote'suz ve `ao.defaultBranch`'siz depoda checkout edilmiş dal benimsenir ve `ao.defaultBranch`'e
  sabitlenir (`SourceLocalHead`). Upstream'in "HEAD'e asla düşme" testi Orkestra davranışına çevrildi (`resolver_test.go`,
  `gitworktree/workspace_integration_test.go` `TestWorkspaceIntegrationAutoAdoptsRemotelessLocalHead`; restore probu HEAD'i ayırır).
- **O3** `service/usage`: `SourceRoots.CodexSlots` (`orkestra_codex_slots.go`, `codexslots.DefaultSlots` + `ORKESTRA_CODEX_SLOTS`, `off`);
  keşif, izinli kökler ve izleyici (`daemon.go` `usagePipelineWatchRoots`) slot 2/3'ü de kapsar. Test: `orkestra_codex_slots_test.go`.
- **O4** `service/playbook/parse.go`: `bagimli:`'sız `[P]` madde örtük bağımlılık almaz (ilk paralel dalga). Test:
  `TestParallelTasksWithoutDepsJoinFirstBatch` (saha playbook'u: T001 | T002,T004 | T003 | T005).
- **O5** `runner.go` `sync`: kullanıcı HEAD'i hedefin atası değilse `Run.UnsyncedDiverged`; digest/günlük `git merge <sha>` önerir
  (`syncHint`). `TestRunDoesNotMoveUserCommittedHead` öneriyi çalıştırıp doğrular.
- **O6** Ayarlar › Genel › "Çıkarken çalışan ajanları kapat" (`ui-settings.json` `stopAgentsOnQuit`, **şimdilik varsayılan açık;
  kalıcı varsayılan kullanıcıya sorulacak**). `main.ts` before-quit → `src/main/quit-agents.ts` (`/sessions?active=true` +
  `/sessions/{id}/kill`, 10 sn sınır). `StopAgentsOnQuitRow.tsx`. Testler: `quit-agents.test.ts`, `StopAgentsOnQuitRow.test.tsx`.
- **D3** `adapters/chatdriver/codexappserver/orkestra_codex_home.go`: app-server'dan önce `CODEX_HOME` doğrulanır; olmayan dizin
  `CHAT_DRIVER_UNAVAILABLE` + yol + çözüm döner. Test: `orkestra_codex_home_test.go`.
- **D4** Playbook digest "Devam" komutu daemon'un kendi yürütülebilirini verir (`Deps.CLIPath`, varsayılan `os.Executable()`;
  `& "<yol>" playbook run "<playbook>"`). `Digest(r, cli)`. Test: `orkestra_digest_test.go`.
- **D5 (i18n)** Sohbet onay düğmeleri (Bir kez izin ver/Reddet/…), "İncele", sohbet kutusu etiketi/yer tutucuları, "daemon API'si hazır
  değil", daemon çıkış mesajı ve kenar çubuğu daemon durumu i18n anahtarlarına taşındı (`ChatComposer.tsx` `chatComposerLabel()`,
  `ChatTimelineItems.tsx`, `ChatWorkspace.tsx`, `useWorkspaceQuery.ts`, `Sidebar.tsx`, `lib/daemon-failure.ts`). Test:
  `i18n/orkestra-tr-leftovers.test.ts`.
- **Playbook "yapamadim"** (fayda-token-test sorun 2) `runner.go` `workerGaveUp`: işçi özeti `yapamadim`/`basarisiz` ise kabul yeşil
  olsa da madde geri alınır, başarısız sayılır. Test: `orkestra_gaveup_test.go`.
- Kapsam dışı (ayrı iş): H1, O7, D1, D2, D5'in i18n dışı kısmı (`.mascot-widget-*.json` artıkları, widget `enabled:false`).

## 18. Yayın: orkesterHAN 1.0.0 (2026-10-01)
- Görünen ad `Orkestra` → `orkesterHAN`: `frontend/package.json` (`productName`, sürüm 1.0.0), `forge.config.ts` (paket adı,
  NSIS/DMG/AppImage `productName`), `src/main.ts` (pencere başlığı, uygulama adı, Hakkında), `tray.ts`, `index.html`,
  9 i18n JSON, `backend/internal/cli/{root,start,playbook}.go` (kurulum yolu değişmedi: `Programs\orkestra\orkestra.exe`).
  Daemon `-trimpath` ile derlenir (`scripts/build-daemon.mjs`): ikiliye derleme makinesinin yolları gömülmez.
  İç kimlikler (çalıştırılabilir `orkestra.exe`, appId, `~/.orkestra`, port, `ORKESTRA_*`) aynı kaldı.
- Tema: `src/styles/tokens.css` varsayılan koyu palet yeşil-siyah (`#0a0a0a` zemin, `#00ff41` vurgu), koyu temada monospace
  başlıklar. Maskot ekranı `idle` rengi `#00ff41`. `moduller/maskot-widget` aynı palet ve monospace yazı.
- Logo: `assets/brand/` (SVG, PNG, ICO, sosyal önizleme), `frontend/assets/icon.{png,ico,icns}`, `orkestra-logo.svg`.
- Birleştirme: fix1 + fix2 birlikte; `lib/daemon-failure.ts` iki düzeltmeyi de korur (çıkış kodu biçimi + yerelleştirilmiş
  "Daemon exited with" mesajı); fix2'nin sinyal metni çakışmasın diye `daemon.message.exitedWithSignal` anahtarına taşındı.
- Belgeler: `README.md`, `README.tr.md`, `CHANGELOG.md`, `NOTICE`; upstream README `docs/UPSTREAM-README.md`'ye taşındı.
  Modül deposu (`moduller/`) bu depoya alındı.
- Maskot ekranı: durum yazıları en çok 5 harflik sayfalar (`mascot-screen.ts` `mascotScreenPages`, `SCREEN_PAGE_MAX`; `F` glifi),
  `Mascot.tsx` sayfaları 1,3 sn'de bir döndürür (`data-screen-page`); kayan yazı yalnız yedek. Aynısı
  `moduller/maskot-widget/src/renderer/{ekran,widget}.js` (`ekranSayfalari`). Testler: `mascot-screen.test.ts`, `Mascot.test.tsx`,
  `moduller/maskot-widget/test/durum.test.js`. `docs/screenshots` altındaki kullanılmayan upstream görselleri kaldırıldı.
