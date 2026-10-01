# maskot — durum göstergesi (React bileşeni)

## Ne yapar
Piksel robot maskotu; orkestra/işçi durumunu (boşta/çalışıyor/bitti/hata/kota/dinliyor/bildirim) animasyonlu sprite ile gösterir. Sunucusuz çalışır.

## Girdi / çıktı
- Girdi: `<Maskot durum isciSayisi slotSayisi bildirimSayisi kotaSifirlanma olcek onYeniGorev onSes onBildirim />` prop'ları.
- Çıktı: ekrana çizilen SVG + sprite katmanlı React bileşeni; tıklama/olay callback'leri (`onYeniGorev` vb.) tetikler.

## Nasıl çalıştırılır
- Demo (bağımlılıksız): `moduller/maskot/demo.html`'i tarayıcıda çift tıkla (React `vendor/` içinde gömülü, MIT). Durum butonları, işçi sayısı, bildirim sayısı, ölçek kontrolleri gelir.
- Gerçek projede: `Maskot.js`'i import et, yalnızca React gerekir (JSX yok, `React.createElement` ile yazılmış).
- Atlas'ı yeniden üretmek için: `python moduller/maskot/gen_atlas.py` (Pillow gerekir) → `atlas.png` (48 px kare, 4 sütun × 7 satır), `atlas-4x.png`, `atlas.json`, `atlas.js`.

## Durumlar
| durum | satır | ekran |
|---|---|---|
| bosta | 4 kare, göz kırpma | `NULL` |
| calisiyor | 4 kare, kollar | `2/3` |
| bitti | 4 kare zıplama ×2, sonra boşta | `OK` |
| hata | 3 kare titreme + kıvılcım | `ERR` |
| kota | 2 kare, çökük + zZ | `KOTA` (tooltip: sıfırlanma saati) |
| dinliyor | 3 kare ses dalgası | ekolayzer çubukları |
| bildirim | 4 kare anten sallanır | `!N` |

## Bağımlılık
React (çalışma zamanı; demo için `vendor/` altında gömülü sürüm var). Atlas yeniden üretimi için Python + Pillow.

## Bilinen sınır
- `codex-pets-react` kullanılmadı: o paket 192×208 kare / 8 sütun atlas ister ve npm derlemesi gerektirir; bu prototip 48 px ve sunucusuzdur. AO frontend'ine geçerken atlas o biçime ölçeklenip paket değerlendirilebilir.
- Bu modül diğer `moduller/*` betiklerinden bağımsızdır.

## Test komutu
Otomatik test yok (görsel bileşen). Duman testi: `moduller/maskot/demo.html`'i aç, her durum butonuna bas, sprite'ın ilgili animasyona ve ekran metnine geçtiğini gözle doğrula.
