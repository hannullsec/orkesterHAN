# ses — sesle prompt (whisper.cpp yerel)

## Ne yapar
Mikrofonla konuşulanı yerel whisper.cpp ile Türkçe metne çevirir ve prompt kutusuna yazar. Ses ve yazı makineden çıkmaz, dışarıya istek gitmez. `bin/`, `models/` git'e girmez (bkz. kök `.gitignore`).

## Girdi / çıktı
- Girdi: mikrofon sesi (tıkla ya da Ctrl+Space basılı tut).
- Çıktı: metin kutusuna düşen Türkçe transkript. **Otomatik göndermez** — Gönder'e basmadan iletilmez.

## Nasıl çalıştırılır
1. Kurulum (bir kez, internet gerekir):
   - `bin/cuda/`: [whisper-cublas-12.4.0-bin-x64.zip](https://github.com/ggml-org/whisper.cpp/releases/download/b5130/whisper-cublas-12.4.0-bin-x64.zip) (içindeki `Release/` düzleştirilir)
   - `bin/cpu/`: [whisper-bin-x64.zip](https://github.com/ggml-org/whisper.cpp/releases/download/b5130/whisper-bin-x64.zip)
   - `models/ggml-large-v3-turbo.bin`: https://huggingface.co/ggerganov/whisper.cpp (GPU yoksa `ggml-small.bin`)
   - Bu makinede ikisi de hazır: `~\.orkestra\voice\bin` ve `~\.orkestra\voice\models` → buraya kopyala ya da junction ver
     (`mklink /J moduller\ses\models %USERPROFILE%\.orkestra\voice\models`, `bin` için de aynısı). Örnek WAV'lar
     (`merhaba.wav`, `iyi-gunler.wav`): `~\.orkestra\voice\samples\`.
2. **Çift tıkla (komut yok):** `whisper-baslat.vbs`'e çift tıkla — hiçbir pencere açmadan, arka planda
   sabit `http://127.0.0.1:8178` adresinde başlar (CUDA varsa otomatik kullanır). Durdurmak için Görev
   Yöneticisi'nden `whisper-server.exe`'yi sonlandır. Model ya da binary yoksa sessiz kalmaz, hatayı **mesaj kutusunda** gösterir (`start-whisper.ps1 -HataKutusu`). [`moduller/maskot-widget`](../maskot-widget/README.md)
   kaynaktan çalıştırılıyorsa bu sunucuyu zaten kendisi başlatır — bu dosyayı yalnız widget'sız
   kullanacaksan ya da widget paketlenmiş kurulumdaysa çalıştırman gerekir.
   - Komut satırından aynı işi elle yapmak istersen: `pwsh moduller/ses/start-whisper.ps1` → yazdığı
     `http://127.0.0.1:PORT` adresini not et (Ctrl+C ile durur; görünür pencerede çalışır).
3. `moduller/ses/demo.html`'i tarayıcıda çift tıklayıp aç, adresi kutuya yaz (whisper-baslat.vbs kullandıysan `http://127.0.0.1:8178`).
4. Mikrofona tıkla ya da Ctrl+Space basılı tutup Türkçe konuş.

## Dosyalar
- `ses-kayit.js`: çekirdek (MediaRecorder → 16 kHz mono WAV → `POST /inference`, `language=tr`; Ctrl+Space bas-konuş).
- `SesButonu.jsx`: `<SesButonu onMetin={...} sunucu="http://127.0.0.1:PORT" />`, React dışında bağımlılık yok.

## Bağımlılık
whisper.cpp binary + model (yukarıdaki kurulum), modern bir tarayıcı (MediaRecorder API), React (yalnız `SesButonu.jsx` kullanılacaksa).

## Bilinen sınır
- whisper.cpp ANSI dosya yolu kullanır; kullanıcı adındaki `ç` gibi karakterler yüzünden model göreli yolla verilmeli.
- İlk istek GTX 1650'de ~80 sn sürebilir (CUDA çekirdekleri bir kez derlenir); sonra 11 sn ses ≈ 6–7 sn.
- Bu modül diğer `moduller/*` betiklerinden bağımsızdır, AO/Orkestra çekirdeğine bağımlı değildir.

## Test komutu
Otomatik test yok (mikrofon + GPU gerektirir). Duman testi: `whisper-baslat.vbs`'e (ya da `start-whisper.ps1`'e) çift tıkla, `demo.html`'i aç, kısa bir cümle söyle, kutuya Türkçe metin düştüğünü gözle doğrula. 2026-10-01'de gerçek modelle (`ggml-large-v3-turbo.bin`) doğrulandı: `whisper-baslat.vbs` pencere açmadan port 8178'de sunucuyu başlattı, `merhaba.wav` örneği `POST /inference`'e gönderildiğinde `{"text":" Merhaba.\n"}` döndü.
