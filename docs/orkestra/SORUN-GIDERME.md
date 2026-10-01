# orkesterHAN — Sorun giderme

Her başlık: belirti → neden → yapılacak. Önce §8'deki loglara bak.

## 1. Daemon açılmıyor ("daemon başlamadı", yükleme ekranında kalıyor)

- **Port dolu:** 3101'i başka süreç tutuyor olabilir.
  `Get-NetTCPConnection -LocalPort 3101 -State Listen | % { Get-Process -Id $_.OwningProcess }`. Eski bir orkesterHAN daemon'uysa
  kapat (`Stop-Process -Id <pid>`); başka bir şeyse `AO_PORT=3111` ile başlat.
- **Bayat run dosyası:** `~/.orkestra/running.json` ölü bir PID'i gösteriyorsa uygulamayı kapat, dosyayı sil, yeniden aç.
- **AO değişkenleri sızmış:** orkesterHAN'ı kurulu AO'nun terminalinden başlattıysan `AO_DATA_DIR`/`AO_PORT`/`AO_RUN_FILE` AO'yu
  gösteriyordur. `Get-ChildItem Env:AO_*` → temizle (`Get-ChildItem Env:AO_* | Remove-Item`) ya da Başlat menüsünden aç.
- **Veritabanı migration hatası:** logda `goose` / `migration` hatası. Eski (0167'li) bir orkesterHAN DB'si otomatik düzeltilir
  (9001, `IF NOT EXISTS`). Başka bir hata için `~/.orkestra/data/ao.db`'yi yedekle (uygulama kapalıyken kopyala) ve logu sakla.
- **Çalışırken kapandı ("orkesterHAN daemon beklenmedik biçimde kapandı", maskot HATA):** daemon çöktü ya da öldürüldü.
  Kart "çıkış kodu -1 (0xFFFFFFFF)" gibi okunur kodu verir (zorla öldürme). "Daemon'ı yeniden başlat" ile kurtar; oturumlar geri gelir.
- **Elle başlatıp hatayı görmek:** `& "<kurulum>\resources\daemon\ao.exe" daemon` — çıktı doğrudan konsola düşer.

## 2. UTF-8 / kullanıcı adı (ör. `C:\Users\koç`)

- **Belirti:** logda `C:\Users\ta�`, `mkdir ... ta�: The system cannot find`, ses modeli "bulunamadı".
- **Neden:** Windows kabuğu OEM kod sayfasıyla (cp857) çıktı veriyor; ya da whisper.cpp ANSI yol kullanıyor.
- **orkesterHAN'da düzeltilmiş olanlar:** kabuk probu UTF-8'e zorlanır (`shell-env.ts`, PowerShell `OutputEncoding`, cmd `chcp 65001`),
  akış `StringDecoder` ile parçalanmadan çözülür (`utf8-stream.ts`), whisper modeli göreli adla açılır.
- **Hâlâ görürsen:** hangi araç? Kendi betiklerinde PowerShell 7 kullan ve `[Console]::OutputEncoding=[Text.UTF8Encoding]::new()` ekle.
  Harici bir ikili ANSI yol istiyorsa dosyayı ASCII bir yola (ör. `C:\OrkestraVeri\`) koyup env ile göster
  (`ORKESTRA_WHISPER_MODEL`, `ORKESTRA_CODEX_SLOTS`).
- Codex `config.toml`'unda `koÃ§` gibi bozuk proje anahtarları görmek zararsızdır (Codex'in kendi eski kaydı).

## 3. Ses yok / hep "hazırlanıyor"

- **Mikrofon gri, ipucu "kullanılamıyor: whisper-server not found / model not found":** dosyalar eksik. Gerekenler:
  `~/.orkestra/voice/bin/cuda/whisper-server.exe` (ya da `bin/cpu/`), `~/.orkestra/voice/models/ggml-large-v3-turbo.bin`
  (CPU için `ggml-small.bin`). Başka makineden kopyala ya da `ORKESTRA_WHISPER_BIN`/`ORKESTRA_WHISPER_MODEL` ver.
- **"Ses hazırlanıyor…" 2–3 dakikadan uzun:** ısıtma bitmedi ya da başarısız. `GET http://127.0.0.1:3101/api/v1/voice`
  → `starting:true` sürüyorsa GPU meşgul olabilir (başka whisper/oyun). `reason` doluysa başlatma hatasıdır; uygulamayı yeniden aç.
  CUDA ikilisi GPU sürücüsüyle uyumsuzsa `bin/cuda`'yı kaldır, CPU ikilisine düşer (yavaş ama çalışır).
- **İlk dikte hâlâ yavaş:** `ORKESTRA_VOICE_PRELOAD=off` ayarlı mı? Kaldır. Ölçüm: `ORKESTRA_VOICE_INTEGRATION=1 go test
  ./internal/service/voice -run TestRealWhisper -v` (ısıtma ~50 sn, ilk dikte ~7 sn beklenir).
- **Kayıt kendiliğinden durdu / "çok uzun sürdü":** kayıt 60 sn ile, yazıya dökme 60 sn ile sınırlı. Daha kısa parçalar halinde
  konuş. Sürekli oluyorsa GPU meşgul olabilir.
- **Daemon öldükten sonra GPU belleği dolu:** eski sürümlerde whisper-server yetim kalıyordu. Artık daemon'la birlikte kapanır;
  hâlâ görüyorsan `Get-Process whisper-server | Stop-Process`.
- **Mikrofon izni:** Windows Ayarlar › Gizlilik › Mikrofon › masaüstü uygulamalarına izin ver. orkesterHAN yalnız ses iznini verir.
- **Ctrl+Space çalışmıyor:** odak bir sohbet kutusunda olmalı. Widget'ta Ctrl+Alt+Space; başka uygulama tutuyorsa kayıt olmaz.
- **Metin geliyor ama gönderilmiyor:** tasarım böyle — dikte yalnız eklenir; Gönder'e/Enter'a sen basarsın.

## 4. Codex yazamıyor / her turda onay penceresi

- **Belirti:** playbook Codex işçisi "salt okunur", dosya oluşturamıyor; ya da her turda UAC/onay penceresi açılıyor.
- **Neden:** playbook hafif yükte `--ignore-user-config` kullanır; bu, `config.toml`'daki `[windows] sandbox` ayarını da düşürür.
  orkesterHAN değeri geri verir: **slotun kendi `config.toml`'undaki `[windows] sandbox`** (`elevated` ya da `unelevated`),
  okunamazsa `unelevated`.
- **Yapılacak:**
  1. Her slotta (`~/.codex`, `~/.codex-2`, `~/.codex-3`) şu olsun:
     ```toml
     [windows]
     sandbox = "unelevated"
     ```
     `elevated` onay penceresi açar; `unelevated` açmaz.
  2. Tek seferlik zorlamak için `ORKESTRA_CODEX_WINDOWS_SANDBOX=unelevated` (ya da `off`: hiç geçme).
  3. Elle dene: `$env:CODEX_HOME="$HOME\.codex-2"; codex exec -s workspace-write --ignore-user-config -c 'windows.sandbox="unelevated"' "deneme.txt oluştur"`.
  4. `~/.codex/rules/default.rules` fren kuralları bir komutu engelliyorsa işçi "reddedildi" der — kuralı kontrol et.

## 5. Kredi bitti / kota dolu

- **"Kredi bitti" (kırmızı):** sağlayıcı "out of credits"/402 döndü. Kota API'si krediyi göstermez; işaret ilk başarısız turda
  konur ve `~/.orkestra/data/codex-slots.json`'da durur, 6 saat sonra gerçek bir turla yeniden denenir. Hesaba kredi eklediysen
  beklemeden temizlemek için uygulama kapalıyken o slotun kaydını dosyadan sil. Geçici hatalar da bu işareti koyabilir
  (geçmişte bir slot böyle görünüp sonra düzeldi).
- **"Kota dolu":** 5 saatlik/haftalık pencere %100. Sıfırlanma saati kartta; işler kuyrukta bekler, kendiliğinden başlar.
- **TUI (terminal) modundaki Codex oturumları:** hataları ayrıştırılmaz; kredi bitse de slot işaretlenmez. Chat modu kullan.

## 6. Slot seçilmiyor / hep aynı slot

- **"CODEX_SLOT_NOT_SIGNED_IN":** o klasörde `codex login` yapılmamış: `$env:CODEX_HOME="$HOME\.codex-3"; codex login`.
- **Hep aynı slot:** diğerleri dolu, kredisiz ya da okunamıyor (Kullanım'da `error`/`stale`). Proje env'i `CODEX_HOME`
  sabitliyor olabilir (proje ayarları) — o zaman `--slot auto` ver ya da env'i kaldır.
- **`ORKESTRA_CODEX_SLOTS=off`** ayarlıysa özellik kapalıdır.
- **"CODEX_HOME dizini bulunamadı: …" (CHAT_DRIVER_UNAVAILABLE):** proje ortamındaki `CODEX_HOME` olmayan bir klasörü
  gösteriyor. Proje ayarlarından düzelt ya da kaldır; hesap seçmek için `--slot 1|2|3|auto` kullan. (Eskiden bu durum
  "chat driver incompatible: app-server connection closed" diye görünüyordu.)
- **"DEFAULT_BRANCH_UNRESOLVED":** remote'suz depoda HEAD ayrık (detached) ya da hiç commit yok. Bir dala geç ve en az bir
  commit at, ya da `orkestra project set-config <id> --default-branch <dal>`.
- **Kullanım sayfası yavaş:** bir slotun `codex app-server`'ı yanıt vermiyor; okuma 15 sn'de kesilir, son bilinen değer kalır.
  `codex --version` ile Codex CLI'ın çalıştığını doğrula.

## 7. Kurulu AO ile çakışma

- İkisi yan yana çalışmak üzere ayrıldı (`~/.ao` ↔ `~/.orkestra`, 3001 ↔ 3101, ayrı appId/pipe/protokol).
- **orkesterHAN'da AO'nun oturumları görünüyor:** orkesterHAN `AO_DATA_DIR`/`AO_PORT` ile AO'ya bağlanmış (§1, sızan `AO_*`).
- **CLI yanlış daemon'a gidiyor:** PATH'teki `ao` kurulu AO'nundur. orkesterHAN için `<kurulum>\resources\daemon\ao.exe`
  ya da `scripts/orkestra.sh` (AO_* temizler).
- **Dev modda pipe çakışması:** orkesterHAN dev `--orkestra-dev` son ekli pipe kullanır; hâlâ çakışırsa bir tarafı kapat.
- **Derin bağlantı yanlış uygulamayı açıyor:** `orkestra-app://` orkesterHAN'ındır; kayıt bozulduysa orkesterHAN'ı yeniden kur.

## 8. Loglar

| Ne | Nerede |
|---|---|
| Daemon (keep-alive modunda) | `~/.orkestra/daemon.log` |
| Daemon (normal) | Electron ana sürecinin stdout'u; görmek için daemon'u elle başlat (§1) ya da `npm run dev` konsolu |
| Playbook koşuları | `~/.orkestra/data/playbooks/<run>/` (`state.json`, tur logları, `defter.md` hedef depoda) |
| Slot kredi işaretleri | `~/.orkestra/data/codex-slots.json` |
| Widget konumu | `~/.orkestra/data/mascot-widget.json` |
| Electron profili (önbellek, localStorage) | `~/.orkestra/electron` |
| Oturum/işçi worktree'leri | `~/.orkestra/data/worktrees/` |
| Durum API'leri | `http://127.0.0.1:3101/api/v1/voice`, `/api/v1/codex-slots`, `/api/v1/playbook-runs` |

Hata bildirirken: belirti, saat, ilgili log satırları ve `GET /api/v1/...` çıktısı yeterli. Loglarda token/anahtar olmaz ama
paylaşmadan önce yine de göz at.
