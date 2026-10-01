# olcum — token/maliyet ölçümü (ccusage)

## Ne yapar
`ccusage` ile Claude ve 3 Codex slotunun (`~/.codex`, `~/.codex-2`, `~/.codex-3`) son 7 günlük token/maliyet kullanımını okur, `bugun` ve `son7gun` satırları olarak CSV'ye ekler. Orkestratör dışı bir ölçümdür — token harcamaz.

## Girdi / çıktı
- Girdi: yok; `ccusage` (npm paketi) kurulu/önbellekte olmalı.
- Çıktı: `-Csv` (varsayılan: betiğin yanındaki `olcum.csv`) dosyasına satır ekler: `zaman,kaynak,donem,input,output,reasoning,cache_create,cache_read,total,cost_usd`. `cost_usd` API eşdeğeridir, abonelik kotası yüzdesi değildir.

## Nasıl çalıştırılır

**Çift tıkla (komut yok):** `olcum-calistir.cmd`'ye çift tıkla → `olcum.ps1`'i çalıştırır, eklenen
satırları konsolda gösterir, kapanmadan önce bir tuşa basmanı bekler.

Komut satırından:
```
powershell -NoProfile -ExecutionPolicy Bypass -File moduller\olcum\olcum.ps1
powershell -File moduller\olcum\olcum.ps1 -Csv C:\OrkestraArsiv\olcum.csv
```
Düzenli ölçüm istenirse elle ya da kendi zamanlanmış görevinle çağır (bu modül zamanlayıcı kurmaz).

## Bağımlılık
`ccusage` (npm önbelleğinde `ccusage.exe` varsa doğrudan onu kullanır — `npx @latest` çözümlemesi ~90 sn sürdüğü için önbellek tercih edilir; yoksa `npx -y ccusage@latest`'e düşer). PowerShell 5.1+.

## Bilinen sınır
- `cost_usd` API listesi fiyatıdır; Claude Max/Codex abonelik planındaki gerçek kullanılan kota yüzdesini göstermez.
- Slot yollarındaki `~/.codex[-N]` sabit; farklı slot adlandırması kullanan kurulumlarda betik içindeki `$sources` elle güncellenmeli.
- Bu modül diğer `moduller/*` betiklerinden bağımsızdır.

## Test komutu
```
powershell -File moduller\olcum\olcum.ps1 -Csv $env:TEMP\olcum-test.csv
```
Beklenen: 4 kaynak (`claude`, `s1`, `s2`, `s3`) × 2 dönem = 8 satır eklenir, exit 0. Kaynağın hiç geçmişi yoksa o satırlar 0 değerle yine de eklenir (hata değildir).
