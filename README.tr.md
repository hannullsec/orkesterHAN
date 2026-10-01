<div align="center">

<img src="assets/brand/orkesterhan-logo-256.png" alt="orkesterHAN logosu" width="160" height="160" />

# orkesterHAN

**Claude planlar. Codex yapar. İkisi için tek bir yerel kokpit.**

Claude Code'u ve birden çok Codex hesabını yan yana çalıştıran, her işi gerçek bir kabul komutuyla kapılayan,
Türkçe sesli dikteyi makinede alan ve ne yaptığını piksel bir maskotla gösteren Windows masaüstü uygulaması.

[![Sürüm](https://img.shields.io/github/v/release/hannullsec/orkesterHAN?color=00ff41&labelColor=0a0a0a&label=s%C3%BCr%C3%BCm)](https://github.com/hannullsec/orkesterHAN/releases/latest)
[![Lisans: Apache-2.0](https://img.shields.io/badge/lisans-Apache--2.0-00ff41?labelColor=0a0a0a)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%2F11-00ff41?labelColor=0a0a0a)
![Telemetri: kapalı](https://img.shields.io/badge/telemetri-kapal%C4%B1-00ff41?labelColor=0a0a0a)
[![Agent Orchestrator fork'u](https://img.shields.io/badge/fork-Agent%20Orchestrator-00ff41?labelColor=0a0a0a)](https://github.com/Untrivial-ai/agent-orchestrator)

[English](README.md) · **Türkçe**

<img src="docs/screenshots/home.png" alt="orkesterHAN ana ekranı" width="860" />

</div>

---

## Neden orkesterHAN?

Tek bir kodlama ajanı çalıştırmak kolay. İki sağlayıcıda, üç hesapta birden çok ajanı; pahalı modeli mekanik işe
harcamadan ve ajanın kendi "bitti" beyanına güvenmeden yönetmek zor. orkesterHAN,
[Agent Orchestrator](https://github.com/Untrivial-ai/agent-orchestrator)'ın tam bu iş akışına göre değiştirilmiş bir
fork'udur: **Claude karar verir, Codex yazar, işin olup olmadığına bir kabul komutu karar verir.**

## Ölçülmüş avantajlar

Rakamlar kendi saha testimizden (4 gerçek görev × 3 yol × 2 tekrar, Ekim 2026). Örneklem küçük: yön gösterir,
istatistik sayılmaz.

| | Yalnız Claude | **Claude planlar, Codex yapar** |
|---|---|---|
| Claude maliyeti (4 görev) | 1,56 $ | **0,40 $ (−%74)** |
| Ortalama kalite puanı | 0,98 | **0,97** (aynı) |
| İnsan müdahalesi | 0 | **0** |
| Süre | 427 sn | 877 sn (≈2 kat yavaş) |

- **Claude harcaması %74 daha az, kalite aynı.** Bedeli açık: iş yaklaşık iki kat uzun sürer ve Codex kotası harcanır
  (görev başına ≈0,5–1,7M Codex token'ı, ~%90'ı önbellekten okuma).
- **Çoklu Codex hesabında otomatik seçim.** En çok üç ChatGPT hesabı (slot); her yeni Codex işçisi kotası en boş slota gider.
  Dolu ya da kredisi biten slot atlanır; hepsi doluysa görev kuyruğa girer, sıfırlanınca kendiliğinden başlar.
- **Yerel çalışma, telemetri yok.** Analitik ve çökme raporu varsayılan kapalı, açılışta GitHub'a çağrı yok, upstream
  güncelleme denetimi kapalı. Dışarı giden tek trafik model istekleri ve kendi başlattığın GitHub işlemleri.
- **Yerel Türkçe ses dikte.** whisper.cpp senin makinende çalışır; ses ve metin dışarı çıkmaz. Metin eklenir, kendiliğinden
  gönderilmez.
- **Maskot widget'ı.** Çerçevesiz, her zaman üstte duran piksel robot HAZIR / ÇALIŞIYOR n/m / BİTTİ / BEKLİYOR / HATA / KOTA /
  DİNLİYOR durumlarını gösterir; sesli notu göndermeden önce onaylatan bir balonu vardır.

## Ekran görüntüleri

| Oturumlar | Kullanım ve kota |
|---|---|
| <img src="docs/screenshots/sessions.png" alt="Oturumlar" width="420" /> | <img src="docs/screenshots/usage.png" alt="Kullanım sayfası" width="420" /> |
| **Maskot widget'ı** | **Sesli dikte** |
| <img src="docs/screenshots/mascot-widget.png" alt="Maskot widget'ı" width="420" /> | <img src="docs/screenshots/voice.png" alt="Sesli dikte" width="420" /> |

## Özellikler

- **Ayrı git worktree'lerinde işçiler** — Claude Code ve Codex oturumları, her biri kendi dalında, tek pencereden
  (upstream Agent Orchestrator'ın her şeyi: Kanban, inceleme, PR akışı, terminaller, tarayıcı paneli).
- **Codex slotları** — `~/.codex`, `~/.codex-2`, `~/.codex-3`, her biri ayrı hesapla giriş yapmış. Kota `codex app-server` ile
  (token yenilemeden) okunur, art arda açılan işçiler kısa bir ceza puanıyla dağıtılır, kredi bitişi algılanıp 6 saat sonra
  yeniden denenir, tüm slotlar doluyken tekilleştirilmiş bir kuyruk işi bekletir.
- **Kabul kapılı playbook** — markdown görev listesi; her madde temiz bir işçide koşar, yalnız kabul komutu geçince "bitti"
  sayılır, en çok 3 tur, checkpoint, iptal ve geri alma. Bağımsız `[P]` maddeler paralel koşar.
- **Kullanım sayfası** — slot başına 5 saatlik ve haftalık kota çubukları; Claude ve her Codex slotu için 7 günlük
  token/maliyet tabloları (`ccusage`, çevrimdışı).
- **Ses** — her sohbet kutusunda bas-konuş (`Ctrl+Space`); model açılışta ısıtılır, ilk dikte saniyeler sürer, kayıt en çok
  60 sn, whisper süreci daemon'la birlikte kapanır.
- **Maskot ve masaüstü widget'ı** — 8 durum, tepsi menüsü, monitörler arasında konum hafızası, `Ctrl+Alt+Space` sesli not.
- **Varsayılan Türkçe arayüz** (İngilizce ve 7 dil daha), yeşil-siyah tema.
- **Upstream AO ile yan yana** — ayrı veri klasörü (`~/.orkestra`), port `3101`, ayrı uygulama kimliği ve derin bağlantı.
- **Yardımcı modüller** (`moduller/`) — bağımsız PowerShell/Node araçları: playbook koşucusu, slot seçici, kullanım ölçer,
  ses başlatıcı, arşiv betiği ve tek başına çalışan maskot widget'ı.

## Kurulum

1. [Son sürümden](https://github.com/hannullsec/orkesterHAN/releases/latest) **`orkesterHAN Setup 1.0.0.exe`** dosyasını indir
   ve çalıştır (kullanıcı başına kurulum, yönetici gerekmez). İstersen `SHA256SUMS.txt` ile doğrula.
2. İşçiler için `PATH`'te şunlar olmalı (uygulamanın kendisi için değil):
   - [Claude Code](https://docs.anthropic.com/en/docs/claude-code) — giriş yapılmış.
   - [Codex CLI](https://github.com/openai/codex) — her slot için bir kez `codex login`:
     `$env:CODEX_HOME="$HOME\.codex-2"; codex login` (`.codex-3` için tekrarla).
   - Git.
3. İsteğe bağlı — ses: [whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases) `whisper-server.exe` dosyasını
   `~/.orkestra/voice/bin/cuda/` (ya da `bin/cpu/`) altına, `ggml-large-v3-turbo.bin` gibi bir modeli
   (yalnız CPU için `ggml-small.bin`) `~/.orkestra/voice/models/` altına koy. Yoksa mikrofon gri olur ve nedenini söyler.

> Kurulum dosyası imzalı değildir; Windows SmartScreen ilk açılışta uyarabilir ("Ek bilgi" → "Yine de çalıştır").

## Hızlı başlangıç

1. orkesterHAN'ı aç → **Projeler › Proje ekle** → bir git deposu seç.
2. **Yeni görev** (`Ctrl+N` ya da maskotun kalem düğmesi) → ajan (Claude Code / Codex), model ve görev → **Başlat**.
   Codex işçilerine slot kendiliğinden atanır.
3. Çok adımlı iş için playbook yaz:

   ```markdown
   - [ ] T001: export komutuna --json bayrağı ekle
     kabul: go test ./internal/export/...
     dosyalar: internal/export/export.go
   - [ ] T002: [P] --json bayrağını README.md'de belgele
     kabul: Select-String -Quiet -Pattern '--json' README.md
   ```

   ve uygulamayla gelen CLI ile çalıştır:
   `& "<kurulum klasörü>\resources\daemon\ao.exe" playbook run .\playbook.md`.
4. **Kullanım** sayfasını ve maskotu izle; dikte için `Ctrl+Space` basılı tut.

Ayrıntılı kılavuz: [docs/orkestra/KULLANIM.md](docs/orkestra/KULLANIM.md).

## Mimari

```
Electron kabuğu (frontend/)                   Go daemon (backend/)  127.0.0.1:3101
 ├─ React arayüz: oturumlar, kullanım, ◄─HTTP/WS─►  ├─ oturum yöneticisi ── işçi başına git worktree
 │  playbook, ayarlar, maskot                      ├─ codexslots ───────── kota okuma, seçim, kuyruk, kredi
 ├─ masaüstü maskot widget penceresi               ├─ playbook ─────────── ayrıştırıcı, koşucu, kabul kapısı
 └─ tepsi, bas-konuş kancası                       ├─ voice ────────────── whisper-server alt süreci
                                                   ├─ ccusage / usage ─── token ve maliyet tabloları
                                                   └─ SQLite  ~/.orkestra/data/ao.db
                                                          │
                              işçiler:  claude   codex (CODEX_HOME = ~/.codex | ~/.codex-2 | ~/.codex-3)
```

Geliştirici belgesi, derleme ve test komutları: [docs/orkestra/GELISTIRICI.md](docs/orkestra/GELISTIRICI.md).
Upstream'e göre her değişiklik dosya dosya [PATCHES.md](PATCHES.md)'de.

## Dürüst sınırlar

- **Yalnız Windows** test edildi. Kod upstream gibi macOS/Linux için derlenir ama orada hiçbir şey doğrulanmadı.
- **Codex yolu ≈2 kat yavaş**; Claude kotası zamandan değerliyse kullan.
- **Kredi bitişi hata anında algılanır** — kota API'si krediyi göstermez, ilk başarısız tur slotu işaretler. TUI modundaki
  Codex oturumları izlenmez; sohbet ve playbook işçileri izlenir.
- **Slot kuyruğu daemon belleğindedir**; daemon yeniden başlarsa bekleyen görevler düşer.
- **Ses için ~1,5 GB model** kendin indirirsin; GTX 1650 sınıfı GPU'da ısınma ~50 sn.
- **"Hafif" playbook işçileri ucuz ama zayıf** — testimizde klasör taraması ya da ikili dosya gerektiren işlerde başarısız oldular.
- **İmzasız, otomatik güncelleme yok.** Yeni sürümleri Releases'tan elle kur.
- Yukarıdaki ölçüm tek makinede 4 görev × 2 tekrar; garanti değil, gösterge.

## Kaynaktan derleme

```powershell
git clone https://github.com/hannullsec/orkesterHAN; cd orkesterHAN\frontend
npm ci
npm run make     # → out\make\orkesterHAN Setup 1.0.0.exe   (Go 1.27+, Node 24 gerekir)
```

Bağımsız maskot widget'ı: `cd moduller\maskot-widget; npm ci; npm run dist`.

## Katkı

Hata kaydı ve PR'lar açıktır. Değişikliği küçük tut, düzeltmeden önce kırmızı sonra yeşil olan bir test ekle ve dokunduğun
dosyaları `PATCHES.md`'ye yaz. Yeni arayüz metni her `frontend/src/renderer/i18n/*.json` dosyasına eklenmeli.
Upstream'in katkı notları da geçerli: [CONTRIBUTING.md](CONTRIBUTING.md).

## Atıf ve lisans

orkesterHAN, Untrivial'ın [Agent Orchestrator](https://github.com/Untrivial-ai/agent-orchestrator) projesinin
[Apache Lisansı 2.0](LICENSE) altındaki **değiştirilmiş bir fork'udur**. Upstream proje, Anthropic ya da OpenAI ile bağı
yoktur ve onlarca onaylanmamıştır. Değişiklikler [PATCHES.md](PATCHES.md) ve [NOTICE](NOTICE) dosyalarında; özgün README
[docs/UPSTREAM-README.md](docs/UPSTREAM-README.md)'de duruyor. Ses [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
(MIT), kullanım tabloları [ccusage](https://github.com/ryoppippi/ccusage) (MIT) kullanır.
