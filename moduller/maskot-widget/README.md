# maskot-widget

Masaüstünde duran küçük maskot: çerçevesiz, şeffaf, isteğe bağlı her zaman üstte, sürüklenebilir
(konum kalıcı), tepsi simgeli. 7 durum gösterir; sesle ya da elle not alır, metni **yalnız Gönder'e
basınca** dışarı verir. Orkestra `birlesik` dalındaki widget'tan (PATCHES §14, Apache-2.0) ayrıldı;
Orkestra'ya bağımlılığı yok. Tek bağımlılık Electron.

## Kurulum (çift tıkla, komut yok)

0. **Kurulum dosyası depoda hazır gelmez** (`dist/` gitignore'da) — bir kez komut satırından üretilir (Node.js 18+ gerekir, ~150 MB indirme, birkaç dakika):
   ```powershell
   cd moduller\maskot-widget
   npm install
   npm run dist
   ```
   Çıktı: `moduller\maskot-widget\dist\Maskot Widget Setup <sürüm>.exe` (~110 MB). Başka makineye bu exe'yi kopyalamak yeter.
1. Üretilen `dist\Maskot Widget Setup <sürüm>.exe`'ye çift tıkla (ayrıntı aşağıda).
2. Kurulum sihirbazı Başlat menüsüne ve masaüstüne **Maskot Widget** kısayolu koyar, bitince uygulamayı kendiliğinden açar.
3. Bir daha çift tıklamak istersen masaüstündeki kısayol yeter; komut satırı gerekmez.

Tepsi menüsü: Maskotu göster, Her zaman üstte, **Windows açılışında başlat** (varsayılan **kapalı**, işaretlersen `app.setLoginItemSettings` ile Windows başlangıcına eklenir), Konumu sıfırla, Çık. Alt+F4 gizler, çıkış tepsiden. İkinci kez başlatmak mevcut pencereyi gösterir.

## Geliştirici kurulumu (kaynaktan çalıştırma)

```powershell
cd moduller\maskot-widget
npm install          # electron + electron-builder
npm start            # ya da: bin\maskot-widget.cmd ac
npm test             # node:test, Electron'suz
```

## Windows kurulum dosyası (.exe) üretme

```powershell
cd moduller\maskot-widget
npm install
npm run dist          # electron-builder --win nsis
```
Çıktı: `dist\Maskot Widget Setup <sürüm>.exe` (NSIS, onClick=false: kurulum yeri seçilebilir).
Sihirbaz Başlat menüsü + masaüstü kısayolu oluşturur (`build\icon.ico`, maskot atlasının ilk karesinden üretildi).
`dist/` git'e girmez (bkz. `.gitignore`) — kurulum dosyası ikili/büyük olduğu için repoya konmaz, her makinede yeniden üretilir.
Sessiz kurulum: `"dist\Maskot Widget Setup <sürüm>.exe" /S` (NSIS standart bayrağı).

## Durumlar

`hazir`, `calisiyor`, `bitti`, `hata`, `kota`, `dinliyor`, `bildirim`. Türkçe karakterli
(`çalışıyor`) ve İngilizce adlar (`working`) da geçer. Ekranda kısa Türkçe yazı çıkar
(`ÇALIŞIYOR 2/3`, `BİLDİRİM 9+`); uzunsa kayar. `dinliyor`, mikrofon açıkken kendiliğinden gelir.

## Durum kaynağı

`ayar.json` içindeki `kaynak`:

- `otomatik` (varsayılan): AO `GET <ao.url>/api/v1/sessions` yanıt veriyorsa işçi durumu oradan
  gelir (canlı işçi sayısı, `ci_failed` → hata, çalışırken duran işçi → bitti; Orkestra'nın
  `/api/v1/codex-slots` yolu varsa tüm slotlar bittiğinde kota). Yanıt yoksa `durum.json`
  okunur, AO 10 sn sonra yeniden denenir.
- `dosya`: yalnız `durum.json` (playbook ile sürmek için bunu seç; AO açıkken de dosyayı gösterir).
- `ao`: yalnız AO; ulaşılamazsa `hata`.

Komut satırı (playbook.ps1'in çağıracağı arayüz, uygulama kapalıyken de çalışır):

```powershell
& "$kok\moduller\maskot-widget\bin\maskot-widget.cmd" durum calisiyor 2        # 2 işçi, slot ayar.json'dan (3)
& "$kok\moduller\maskot-widget\bin\maskot-widget.cmd" durum calisiyor 2 3
& "$kok\moduller\maskot-widget\bin\maskot-widget.cmd" durum hata --mesaj "test kırıldı"
& "$kok\moduller\maskot-widget\bin\maskot-widget.cmd" durum bildirim --bildirim 4
& "$kok\moduller\maskot-widget\bin\maskot-widget.cmd" durum                    # şu anki durumu JSON yazdırır
& "$kok\moduller\maskot-widget\bin\maskot-widget.cmd" yol                      # veri klasörü
```

Çıkış kodu: 0 tamam, 2 hatalı girdi (dosyaya dokunulmaz). Çalışan widget dosyayı 1,5 sn'de bir yoklar.
Dosyayı doğrudan yazmak da olur: `durum.json` → `{"durum":"calisiyor","calisan":2,"slot":3,"bildirim":0,"mesaj":""}`.

## Ayar ve veri

Veri klasörü: `%APPDATA%\maskot-widget` (başka yer için `MASKOT_WIDGET_DIR`). İçinde:
`ayar.json` (elle, isteğe bağlı), `konum.json` (uygulama yazar: görünür, üstte, x, y), `durum.json`.

```json
{
  "kaynak": "otomatik",
  "ao": { "url": "http://127.0.0.1:3001" },
  "ses": { "url": "http://127.0.0.1:8178", "dil": "tr" },
  "gonder": { "komut": [] },
  "slot": 3,
  "kisayol": "Control+Alt+Space"
}
```

`ayar.json` değişikliği yeniden başlatınca geçerli olur.

## Ses ve konuşma balonu

- Ses `moduller/ses`'in whisper-server'ını kullanır (`ses.url`, whisper.cpp `POST /inference`).
  Varsayılan adres `http://127.0.0.1:8178`.
  **Kendiliğinden başlatma (geliştirme ağacında):** widget açılışta sunucuyu yoklar; yanıt yoksa ve
  yanında (`../../ses`) `start-whisper.ps1` bulursa onu **gizli pencerede** kendisi başlatır (bkz.
  `src/lib/sesSunucu.js`), kapanırken de kapatır. Bu yalnız depo içinde kaynaktan çalıştırınca işler;
  **paketlenmiş kurulumda** (`npm run dist` ile üretilen .exe) `moduller/ses` yanında bulunmaz, bu
  durumda hiçbir şey yapmaz (no-op) — sunucuyu elle ya da aşağıdaki gibi başlatman gerekir:
  `moduller/ses/whisper-baslat.vbs`'e çift tıkla (pencere açmadan port 8178'de başlatır) ya da
  `pwsh moduller/ses/start-whisper.ps1 -Port 8178`. Widget sunucu zaten çalışıyorsa dokunmaz, ikinci
  kez başlatmaz. Sunucu 10 sn'de bir yoklanır; yanıt yoksa mikrofon düğmesi pasif.
- Mikrofon düğmesi ya da Ctrl+Alt+Space kaydı açar/kapatır; yazı balona eklenir. Kalem düğmesi boş
  balon açar (elle yazmak için).
- Balon: Kopyala, Düzenle, Sil, Gönder. **Otomatik gönderim yok**: dikte yalnız balona düşer.
- Gönder: `gonder.komut` boşsa panoya kopyalar. Doluysa komutu kabuksuz başlatır ve metni
  **stdin**'e yazar (ör. `["powershell","-NoProfile","-File","C:\\yol\\gonder.ps1"]`); metin
  argümana konmaz, kabuk kaçışı derdi yok. Sıfır dışı çıkış balonda hata olarak görünür.

## Sınırlar

- Bas-konuş basılı tutma değil **aç/kapa** (Electron `globalShortcut` yalnız basışı bildirir);
  Orkestra'daki `uiohook-napi` bilinçli olarak eklenmedi. Kısayol başka uygulamada tutuluyorsa kayıt olmaz.
- AO kaynağında bildirim sayısı ve kota (saf AO'da `/codex-slots` yok) gösterilmez; bunlar için `dosya` kaynağı.
- `durum.json` eskimez: playbook bitince `durum hazir` yazmalı.
- `bitti` iki kez zıplar, sonra boşta animasyonuna döner (dosya `bitti` kalsa da).
- Yalnız Windows'ta denendi; kod macOS/Linux'ta da çalışacak biçimde yazıldı (tepsi davranışı değişebilir); NSIS kurulum yalnız Windows hedefler.
- Ses kendiliğinden başlatma yalnız kaynak ağacında (`npm start` / `bin\maskot-widget.cmd ac`) işler; paketlenmiş .exe'de `moduller/ses` bulunmaz, kullanıcı `whisper-baslat.vbs` ile elle başlatmalı.
