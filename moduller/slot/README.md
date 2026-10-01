# slot — en boş Codex hesabını seç

## Ne yapar
Üç `CODEX_HOME` slotundan (`~/.codex`, `~/.codex-2`, `~/.codex-3`) kota/kredisi en boş olanını seçer. Her slot için ayrı `codex app-server` açar, `account/rateLimits/read` çağırır, skor = 5 saatlik/haftalık kullanım yüzdesinin büyüğü. Dolu ya da 429/kredi-bitti hatası veren slotu sıfırlanma zamanına kadar durum dosyasına işaretler ve bir daha yoklamaz.

## Girdi / çıktı
- Girdi: yok (proje adı/önek parametreyle değiştirilebilir), çalışan `codex` CLI.
- Çıktı: `-Cikti Proje` (varsayılan) → `claudeandcodex-s<N>` proje adı stdout'a; `-Cikti Home` → `CODEX_HOME` yolu; `-Detay` ile stderr'e skor tablosu.
- Çıkış kodu: uygun slot bulunduysa 0, hiçbiri uygun değilse **2**.
- Durum dosyası: `%LOCALAPPDATA%\orkestra\slot-durum.json` (dolu slot + sebep + sıfırlanma zamanı).

## Nasıl çalıştırılır
```
$p = & moduller\slot\slot-sec.ps1                      # proje adı, örn. claudeandcodex-s2
$h = & moduller\slot\slot-sec.ps1 -Cikti Home          # CODEX_HOME yolu
moduller\slot\slot-sec.ps1 -Detay                      # tabloyu da göster (stderr)
moduller\slot\slot-sec.ps1 -Isaretle 1 -Sebep '429'    # çalışırken kota biten slotu işaretle
moduller\slot\slot-sec.ps1 -Temizle                    # durum dosyasını sil
```

## Bağımlılık
`codex` CLI PATH'te ve `~/.codex[-N]` altında en az bir slot giriş yapmış olmalı. PowerShell 5.1+ (Windows); UTF-8 konsollu ajan kabuklarında (AO/Claude Code) da 5.1 ile çalışır.

## Bilinen sınır
- Kota API'si "kredi bitti" durumunu göstermez; yalnızca hata anında (429 / "out of credits" metni) öğrenilir. Ne zaman yeniden denenir: okuma hatasında 429/kredi → **30 dk** sonra; `-Isaretle` ile → dolu pencerenin (5 saat/haftalık) sıfırlanma zamanı, okunamazsa **1 saat** (en az 5 dk); `-KadarUnix` ile elle verilen zaman.
- TUI modundaki Codex oturumlarının kredi hatası okunmuyor; yalnızca `codex app-server` üzerinden okunabiliyor.
- Bu makinede kayıtlı slot yoksa ya da `codex app-server` zaman aşımına uğrarsa tüm slotlar "okunamadi" ile exit 2 döner (bu normaldir, hesap CLI ile giriş yapılmamışsa beklenen davranıştır).
- [`moduller/playbook`](../playbook/README.md) bu betiğe `..\slot\slot-sec.ps1` göreli yoluyla bağımlıdır; iki modül birlikte taşınmalı.

## Test komutu
```
powershell -File moduller\slot\slot-sec.ps1 -Detay
```
Geçerli hesap girişi varsa: bir slot adı + exit 0. Hiçbir slota girilmemiş/`codex` yoksa: "okunamadi: zaman asimi" satırları + exit 2 — bu, betiğin hatasız kapandığını gösterir, arıza değildir.
