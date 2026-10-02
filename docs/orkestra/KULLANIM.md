# orkesterHAN — Kullanım kılavuzu

orkesterHAN, Agent Orchestrator'ın (AO, Apache-2.0) yerel bir fork'udur. Tek pencerede Claude Code ve Codex işçilerini
yönetir; üç Codex hesabını (slot) kotaya göre dağıtır, playbook'ları kabul komutuyla kapılayarak yürütür, Türkçe sesle
dikte alır ve durumunu bir piksel maskotla gösterir. Her şey makinede çalışır; dışarıya yalnız model istekleri gider.

İlgili belgeler: [GELISTIRICI.md](GELISTIRICI.md) (mimari, derleme, test) ·
[GUNCELLEME.md](GUNCELLEME.md) (upstream'i alma) · [SORUN-GIDERME.md](SORUN-GIDERME.md) ·
yama listesi [../../PATCHES.md](../../PATCHES.md).

---

## 1. Kurulum

1. Kurulum dosyası: `frontend\out\make\orkesterHAN Setup <sürüm>.exe` (derleme: GELISTIRICI.md §5).
   Sihirbaz kullanıcı başına kurar (yönetici gerekmez); klasörü değiştirebilirsin.
2. Gerekenler (işçiler için, orkesterHAN'ın kendisi için değil):
   - **Claude Code** (`claude` PATH'te, Max hesabıyla giriş yapılmış).
   - **Codex CLI** (`codex` PATH'te; npm ile kurulduysa `%APPDATA%\npm\codex.cmd`).
   - **Git** (işçiler ayrı `git worktree`'de çalışır).
3. Kurulu AO ile yan yana çalışır, birbirine dokunmaz:

| | AO | orkesterHAN |
|---|---|---|
| Veri | `~/.ao` | `~/.orkestra` |
| Port | 3001 | 3101 (dev: 3102) |
| Uygulama kimliği | AO'nunki | `dev.orkestra.desktop` |
| Derin bağlantı | `ao-app://` | `orkestra-app://` |

## 2. İlk açılış

- Arayüz Türkçe ve koyu temayla açılır (Ayarlar › Genel'den değişir; seçim `ui-settings.json`'a yazılır).
- Açılışta daemon (`orkestra.exe` içindeki `ao`) başlar ve `127.0.0.1:3101`'de dinler. Yükleme ekranı birkaç saniye sürer.
- Ses kuruluysa daemon whisper-server'ı **arka planda ısıtır** (bkz. §8); ilk 1–2 dakika mikrofon "Ses hazırlanıyor" der.
- Telemetri, Sentry, otomatik güncelleme ve upstream'e giden istekler kapalıdır (açmak için bkz. GELISTIRICI.md §4).
- Açılışta GitHub'a hiçbir istek gitmez (`gh api` yok). GitHub yalnız sen bir GitHub özelliği kullanınca çağrılır
  (ör. içe aktarmada "GitHub'da depo oluştur"u açmak, GitHub'dan klonlamak).
- Ana ekranda saate göre karşılama, hızlı eylemler ve "Hesaplar ve kota" özeti (slot başına kalan kota çubuğu) vardır.

## 3. Proje ekleme

1. Sol menü › **Projeler** › *Proje ekle* → bir git deposu klasörü seç (ya da klonla).
   - Klasörün remote'u yoksa diyalog **yerel kal** ile açılır: "GitHub'da depo oluştur (isteğe bağlı)" kapalıdır,
     gerekirse yalnız `git init` + ilk commit yapılır, remote eklenmez ve GitHub'a bağlanılmaz. Anahtarı açarsan
     sahip/depo adı sorulur, GitHub'da depo açılıp `origin` olarak eklenir ve push edilir.
   - Proje kimliği klasör adından türetilir; Türkçe harfler ASCII'ye çevrilir (`Türkçe Proje ğüşİöç` → `turkce-proje-gusioc`).
     Başka bir kimlik için CLI'da `--id`.
   - Remote'suz projede varsayılan dal yerel HEAD'den çözülür (ilk işçide checkout edilmiş dal, `ao.defaultBranch`
     olarak depoya sabitlenir). Değiştirmek için `orkestra project set-config <id> --default-branch <dal>`.
2. Proje ayarlarında varsayılan ajanı (Claude Code / Codex), kurulum komutlarını ve proje ortam değişkenlerini verebilirsin.
3. Proje ortamında `CODEX_HOME` sabitlersen ve işçiye `--slot` verilmezse o değer korunur; otomatik slot seçimi devre dışı kalır.

## 4. İşçi başlatma

- Arayüz: proje sayfasında *Yeni görev* (⌘/Ctrl+N ya da maskotun kalem düğmesi) → ajan, model, görev metni → *Başlat*.
  Her işçi kendi worktree'sinde, temiz bir oturumda tek görevi yapar.
- Komut satırı: orkesterHAN'ın CLI'ı kurulum klasöründeki `resources\daemon\ao.exe`'dir (PATH'teki `ao` kurulu AO'nundur,
  karıştırma). Bir kez takma ad tanımla ve kurulu AO oturumunun `AO_*` değişkenlerini temizle:

```powershell
Get-ChildItem Env:AO_* | Remove-Item                      # AO içinden çalışıyorsan şart
Set-Alias orkestra "<kurulum klasörü>\resources\daemon\ao.exe"
orkestra spawn --project <proje-id> --harness codex --slot auto --name "readme" --prompt "README'yi güncelle"
orkestra spawn --project <proje-id> --harness claude-code --name "testler" --prompt "Testleri düzelt"
```

  (Git Bash'te aynısı: `ORKESTRA_BIN=<yol> scripts/orkestra.sh <komut>`.) Aşağıdaki `orkestra` örnekleri bu takma adı kullanır.
- `--slot auto|1|2|3`: yalnız Codex işçileri için. Verilmezse `auto`.
- Kural: aynı anda en çok 3 paralel işçi (3 Codex hesabı = 3 işçi).

## 5. Otomatik slot seçimi (Codex hesapları)

- Slotlar: `1=~/.codex`, `2=~/.codex-2`, `3=~/.codex-3`. Her klasörde ayrı bir ChatGPT hesabıyla `codex login` yapılmış olmalı.
  Başka yollar için `ORKESTRA_CODEX_SLOTS="1=D:\codex-a,2=D:\codex-b"`; `off` özelliği kapatır.
- Codex işçisi açılırken orkesterHAN her slotun kotasını okur (`codex app-server`, token yenilemeden) ve **en boş** slotu seçer.
  Son 3 dakikada seçilen slot geçici ceza puanı alır; art arda açılan işçiler slotlara dağılır.
- Seçilen slot oturuma kalıcı yazılır (`CODEX_HOME`); çalışan oturumun hesabı **değişmez**. `auth.json` kopyalanmaz, proxy yok.
- **Kota dolu** (%100 pencere, 429, "usage limit"): slot sıfırlanma saatine kadar atlanır.
- **Kredi bitti** (402, "out of credits", entitlement): kota API'si bunu göstermez; ilk başarısız turda öğrenilir, işaret
  `~/.orkestra/data/codex-slots.json`'a yazılır, slot 6 saat atlanır, sonra gerçek bir turla yeniden denenir.
- **Hepsi doluysa** görev kuyruğa girer (bilgi bildirimi: "kuyrukta, HH:MM'de başlayacak"); sıfırlanınca kendiliğinden açılır.
  Aynı görev ikinci kez kuyruğa girmez. Kuyruk daemon belleğindedir: daemon yeniden başlarsa bekleyenler düşer.
  Kuyruktaki işi iptal: `DELETE /api/v1/codex-slots/queue/<id>`.

## 6. Kullanım sayfası

Sol menü › **Kullanım**:
- Üstte üç kart: bugün, son 7 gün, şu an uygun slot.
- Slot kartları: hesap e-postası, plan, 5 saatlik ve haftalık pencere kullanımı, sıfırlanma saati. Kalan kota çubuğu
  yeşil (>%30), sarı (%11–30), kırmızı (≤%10). Kredisi/kotası biten slot kırmızı "Kredi bitti" / "Kota dolu" rozetiyle görünür.
- ccusage tabloları: Claude ve her Codex slotu için 7 günlük token/maliyet (ccusage önbellekteki `ccusage.exe` ile, çevrimdışı;
  sonuç 5 dk önbellekte, *Yenile* önbelleği atlar). `ORKESTRA_CCUSAGE_BIN` ile ikili yolu verilebilir.
- Oturum tablosu: orkesterHAN oturumlarının token kullanımı. Codex oturumları üç slot klasörünün hepsinden okunur
  (`~/.codex`, `~/.codex-2`, `~/.codex-3`; `ORKESTRA_CODEX_SLOTS` verilmişse oradaki yollar, `off` ise yalnız `CODEX_HOME`).

## 7. Playbook: yaz, çalıştır, iptal et

Playbook, maddeleri tek tek temiz işçilere yaptıran ve her maddeyi **kendi kabul komutuyla** kapılayan bir markdown listesidir.
"Bitti" = kabul komutu geçti; model beyanı sayılmaz.

### Yazma

```markdown
- [ ] T001: merhaba.txt oluştur, içeriği 'merhaba dunya'
  kabul: (Get-Content merhaba.txt -Raw).Trim() -eq 'merhaba dunya'
  dosyalar: merhaba.txt
- [ ] T002: [P] sayilar.txt'ye 1..10 yaz
  kabul: (Get-Content sayilar.txt).Count -eq 10
- [ ] T003: README'ye kullanım bölümü ekle
  bagimli: T001, T002
  oncelik: yuksek
- [ ] T004: sürüm numarasını belirle <!-- HITL: insan kararı -->
```

- `kabul:` PowerShell komutu (Windows) — çıkış kodu 0 ya da `True` = geçti. En çok 5 dk.
- `dosyalar:` işçiye odak ipucu. `bagimli:` önce bitmesi gerekenler. `oncelik:` sıralama.
- `[P]` paralel güvenli (en çok 3 işçi aynı anda). `<!-- HITL: ... -->` insan bekleyen madde: koşu orada durur.
- Örtük bağımlılık: `bagimli:` yazılmamış normal madde kendinden önceki **tüm** maddeleri bekler; `bagimli:` yazılmamış
  `[P]` madde **hiçbir** maddeyi beklemez ve ilk paralel dalgaya girer. `[P]` olmayan madde tek başına koşar.
- Sıra deterministiktir: öncelik > az bağımlılık > dosyadaki sıra (`orkestra playbook next playbook.md` gösterir).
  Örnek (T002 ve T004 `[P]`, T003 `bagimli: T002`, T005 `bagimli: T001, T003`): T001 → T002+T004 → T003 → T005.

### Çalıştırma

```powershell
orkestra playbook run .\playbook.md                    # varsayılan: claude işçisi, 3 tur, paralel 3
orkestra playbook run .\playbook.md --engine codex --slot auto
orkestra playbook run .\playbook.md --model haiku --max-rounds 2 --parallel 1
orkestra playbook run .\playbook.md --detach           # başlat ve dön
orkestra playbook list
orkestra playbook status <run-id>
```

Nasıl yürür:
- Depo temiz olmalı. Koşu kendi entegrasyon worktree'sinde çalışır (`~/.orkestra/data/playbooks/<run>/wt/_entegre`);
  senin çalışma dizinine yalnız sonunda `git merge --ff-only` ile, HEAD koşunun bıraktığı yerdeyse aktarılır. Sen bu arada
  depoda çalışırsan aktarılmaz; digest'te çalıştırman gereken komut yazar: HEAD'in sonucun atasıysa `git merge --ff-only <sha>`,
  sen ayrı commit attıysan (dallar ayrıştıysa) `git merge <sha>`.
- Her madde: ayrık worktree → işçi turu → kabul. Kırmızıysa hata çıktısı aynı işçiye döner; **en çok 3 tur**.
  Aynı hata iki kez tekrarlanırsa takılma dedektörü durdurur. Başarısız madde checkpoint'e geri alınır.
- Başarılı madde: commit + `refs/orkestra/checkpoints/<run>/<n>`, `defter.md` işaretlenir. Paralel maddeler birleşince
  kabul komutları birleşik ağaçta yeniden koşar.
- Codex işçileri hafif yükle çalışır (`--ignore-user-config --ephemeral`, düşük akıl yürütme); slotun `config.toml`'undaki
  `[windows] sandbox` değeri geri verilir (bkz. SORUN-GIDERME "Codex yazamıyor"). `--full` tam kullanıcı ayarını yükler.
- İşçi özeti ADHD rapor biçimindedir: ilk satır sonuç, adım n/m, gereksiz özet yok.
- İşçi özetinde `durum` **yapamadim** (ya da basarisiz) ise kabul komutu yeşil olsa da madde başarısız sayılır, geri alınır
  ve koşu durur (zayıf kabul komutu yanlış "bitti" üretmesin).
- Durunca digest'teki "Devam" komutu orkesterHAN CLI'ını tam yoluyla verir (`& "<kurulum>\resources\daemon\ao.exe" playbook run "<playbook>"`);
  PATH'teki `ao` kurulu AO'nundur, onu kullanma.

### İptal

```powershell
orkestra playbook cancel <run-id>
```

Uçuştaki maddeler geri alınır, koşu "kullanıcı durdurdu" ile biter; bitmiş maddeler kalır. Uygulama kapanırken koşular
30 sn içinde düzgünce durdurulur; açılışta yarım kalan worktree'ler temizlenir.

Eski betik: `moduller/playbook/playbook.ps1` aynı biçimi okur (çekirdek sürümü tercih et).

## 8. Ses (Türkçe dikte)

- Yerel whisper.cpp; ses ve metin makineden çıkmaz. Dosyalar:
  `~/.orkestra/voice/bin/cuda/whisper-server.exe` (yoksa `bin/cpu/`), `~/.orkestra/voice/models/ggml-large-v3-turbo.bin`
  (yalnız CPU varsa `ggml-small.bin`). Yoksa mikrofon gri ve nedenini söyler. Başka makineye model (1,5 GB) bir kez kopyalanır.
- **Isıtma:** daemon açılınca whisper-server arka planda başlar ve kısa sessiz bir kayıtla bir kez çalıştırılır (GTX 1650'de
  ~50 sn). Bu sürede mikrofon (sohbet kutusu, ana maskot, widget) **pasiftir**, üzerine gelince "Ses hazırlanıyor…" der, kayıt
  almaz, maskot "dinliyor"a geçmez. Hazır olunca ilk dikte birkaç saniye sürer (ölçüm: 6,7 sn). GPU belleğini boş tutmak
  istersen `ORKESTRA_VOICE_PRELOAD=off`: o zaman ilk basışta başlar.
- **Sınırlar:** bir kayıt en çok **60 sn** sürer, sonra kendiliğinden durup yazıya dökülür; yazıya dökme 60 sn'de bitmezse
  "çok uzun sürdü" hatası verir (takılı "DİNLİYOR" kalmaz).
- whisper-server daemon'un alt sürecidir; daemon kapanınca ya da **zorla öldürülünce** de kapanır (Windows iş nesnesi), GPU
  belleği yetim kalmaz.
- Kullanım: sohbet kutusunda ataç yanındaki mikrofon — tıkla ya da **Ctrl+Space basılı tut**, konuş, bırak.
  Metin imlece eklenir; **otomatik gönderilmez**. Ctrl+Space son odaklanan sohbet kutusuna gider.

## 9. Maskot ve masaüstü widget'ı

- Sol menünün altında piksel robot; 8 durum: **HAZIR, ÇALIŞIYOR n/m** (çalışan işçi + çalışan playbook maddesi / slot),
  **BİTTİ** (işçi turu bitti, 6 sn), **BEKLİYOR** (bir işçi onay ya da yanıt bekliyor; BİTTİ sayılmaz),
  **HATA** (`ci_failed`, başlatması başarısız işçi, daemon'un reddettiği yeni görev (6 sn) ya da **daemon kapandı**),
  **KOTA** (tüm Codex slotları dolu; ipucunda sıfırlanma), **DİNLİYOR** (kayıt sırasında),
  **BİLDİRİM n** (yeni okunmamış bildirim, 6 sn). Düğmeler: yeni görev, ses, bildirim merkezi.
  Ekran 5 harf genişliğindedir; ekranda kısa sözcükler görünür, sayılı durumlar sırayla döner: HAZIR, AKTİF ↔ n/m, BİTTİ,
  ONAY? (bekliyor), HATA, KOTA, KAYIT (dinliyor), YENİ ↔ n (bildirim). Tam durum adı ipucunda ve ekran okuyucu etiketindedir.
- Maskotun mikrofonu ses hazır olunca etkindir: sohbet kutusu açıksa onda, değilse **masaüstü widget balonunda** dikte eder
  (widget gizliyse açılır). Ses kullanılamıyorsa düğme gri ve ipucunda nedeni yazar (ör. model bulunamadı).
- CLI'dan (`spawn`) başlatılıp hemen reddedilen görev kayıt bırakmadığı için maskota yansımaz; hatası CLI çıktısındadır.
  Ayarlar › Genel › "Maskotu göster".
- **Masaüstü widget'ı** (Ayarlar › Genel › "Masaüstü maskotu", "Her zaman üstte"): çerçevesiz, şeffaf pencere; maskotu
  sürükle, konum kalıcı (`~/.orkestra/data/mascot-widget.json`), monitör sökülünce ekrana geri gelir. Tepsi: Maskotu göster,
  Her zaman üstte, orkesterHAN'ı aç, Çık. Widget açıkken ana pencereyi kapatmak uygulamayı tepside yaşatır.
  Widget'ı Alt+F4 ile kapatmak onu yalnız bu oturum için gizler; kalıcı aç/kapa tepsi ya da Ayarlar'dandır.
  Daemon kapanırsa widget birkaç saniye içinde HATA gösterir.
- **Onaylı ses balonu:** Ctrl+Alt+Space (basılı tut; native kanca yüklenemezse aç/kapa) ya da widget'ın mikrofonu →
  metin balonda. Kopyala / Düzenle / Sil / hedef seç (çalışan oturum ya da projede yeni görev) / **Gönder**.
  Metin yalnız Gönder'e basınca gider. Son 20 not geçmişte.
- orkesterHAN'dan bağımsız küçük sürüm: `moduller/maskot-widget/` (AO/Orkestra API'sinden ya da
  `maskot-widget durum calisiyor 2` komutundan durum alır; kendi README'si).

## 10. Ayarlar (orkesterHAN'a özgü olanlar)

| Yer / değişken | Ne yapar |
|---|---|
| Ayarlar › Genel › Dil | Türkçe varsayılan; eksik anahtar İngilizceye düşer |
| Ayarlar › Genel › Tema | Koyu varsayılan |
| Ayarlar › Genel › Maskot / Masaüstü maskotu / Her zaman üstte | §9 |
| Ayarlar › Genel › Çıkarken çalışan ajanları kapat | Açıkken *Çık*'ta çalışan işçi oturumları kapatılır (değişiklikli worktree korunur, `restore` ile geri açılır); kapalıyken ajanlar arka planda çalışmaya devam eder. **Şimdilik varsayılan açık; kalıcı varsayılan kullanıcıya sorulacak.** |
| `ORKESTRA_CODEX_SLOTS` | Slot yolları ya da `off` |
| `ORKESTRA_CODEX_WINDOWS_SANDBOX` | Playbook Codex işçisinin Windows sandbox'ı (`elevated`/`unelevated`/`off`); boşsa slotun `config.toml`'u |
| `ORKESTRA_CODEX_GLOBAL_SWITCH=on` | AO'nun global Codex hesap geçişini (auth.json kopyası) geri açar — önerilmez |
| `ORKESTRA_VOICE_PRELOAD=off` | Açılışta ses ısıtmayı kapatır |
| `ORKESTRA_WHISPER_BIN` / `ORKESTRA_WHISPER_MODEL` | whisper ikilisi / model yolu |
| `ORKESTRA_CCUSAGE_BIN` | ccusage ikilisi |
| `ORKESTRA_UPSTREAM_UPDATES=on` | Upstream güncelleme/feature-build isteklerini açar (varsayılan kapalı) |
| `AO_DATA_DIR`, `AO_PORT`, `AO_RUN_FILE` | Veri dizini, port, run dosyası (öncelikli) |

Ortam değişkenleri uygulamayı başlatan ortamdan okunur (kalıcı yapmak için Windows "Ortam değişkenleri" ya da `setx`).

## 11. Sık sorunlar (kısa)

- Açılmıyor / "daemon başlamadı" → SORUN-GIDERME §1.
- Mikrofon gri ya da hep "hazırlanıyor" → SORUN-GIDERME §3.
- Codex işçisi dosya yazamıyor ya da her turda onay istiyor → SORUN-GIDERME §4.
- Slot "Kredi bitti" gösteriyor → SORUN-GIDERME §5. Hep aynı slot seçiliyor → §6.
- Kurulu AO ile karışma (yanlış port, yanlış oturumlar) → SORUN-GIDERME §7.
