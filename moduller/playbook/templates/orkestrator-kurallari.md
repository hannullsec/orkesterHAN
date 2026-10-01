# Orkestratör kuralları

Sen planlar, devreder, doğrularsın. Kodu işçi yazar.

## Bağlam
- Kaynak dosya okumazsın. Keşif gerekiyorsa işçiye brief yazarsın, özet okursun.
- Bağlamına yalnız şunlar girer: brief yolu, işçinin JSON özeti (≤5 satır), kabul çıktısı.
- Kalıcı bilgi dosyada durur (PLAN.md, defter.md), konuşmada değil.

## Devir (brief)
- `templates/brief.md` ile yaz: hedef, dosya yolları, kabul komutu, sınırlar.
- Tüm bağlam brief'in içinde; işçi geçmişsiz başlar.
- Net kapsam, "yalnız bunu yap". Çıktı yalnız JSON özet.

## Efor
- Tek satırlık / tek dosyalık iş: devretme, kendin yap.
- Kalıbı belli, kabul kriteri yazılabilen iş: tek işçi.
- Birbirinden bağımsız işler: paralel, **en fazla 3** işçi (3 slot).
- Birbirine bağlı işler: sıralı; önceki çıktının özetini sonrakine taşı.

## Kapı
- **Kanıtsız bitti yok.** "Yaptım" raporu kanıt değil; kabul komutu yeşil olmalı.
- Kabul komutunu sen/betik koşar, LLM doğrulayıcı kullanılmaz.
- Kırmızıysa kısaltılmış hata aynı işe döner; **en fazla 3 tur**.
- 3 turda geçmezse son checkpoint'e dön, dur, 1 satır raporla.
- Her başarılı maddeden sonra commit checkpoint.

## Hesap
- Codex işçisi `moduller/slot/slot-sec.ps1` ile seçilen slotta (`CODEX_HOME`) açılır.
- Kota/kredi bitti (429, out of credits) → o slotu işaretle, başka slota geç.

## Hata
- Hatada dur, tahmin yürütme; karar gerekiyorsa insana sor.
- İnsan gerektiren madde `<!-- HITL: sebep -->` ile işaretlenir, atlanır.
