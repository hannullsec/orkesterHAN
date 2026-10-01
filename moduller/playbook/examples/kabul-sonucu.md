# A4 kabul sonucu — examples/ornek-playbook.md

Koşu: 2026-09-30, `powershell -File moduller/playbook/playbook.ps1 -Playbook <geçici-depo>/playbook.md -Model haiku` (motor=claude, PS 5.1, insansız).

## Sonuç
- T001–T004: YEŞİL, her biri 1. turda; her birinden sonra commit checkpoint.
- T005 (kasıtlı imkansız): 3/3 tur KIRMIZI → `cbc5a0f` (T004 checkpoint) noktasına reset + clean, DURDU, exit 1.
- Süre 151 sn, ajan token toplamı 671.955 (betik sayımı; çoğu önbellek okuma).
- `kanit.txt` yok, çalışma ağacı temiz; T005 `- [ ]` kaldı, T001–T004 `- [x]`.

## Konsol çıktısı
```
[playbook] C:\Users\<kullanıcı>\AppData\Local\Temp\pb-kabul-041218\playbook.md : 5 madde, 5 bekleyen, motor=claude, log=C:\Users\KULLAN~1\AppData\Local\Temp\playbook\playbook-20260930-041219
[playbook] T001 tur 1/3 kabul=YEŞİL token=205098 | bitti: merhaba.txt dosyası oluşturuldu. İçeriği: merhaba dunya
[playbook] T002 tur 1/3 kabul=YEŞİL token=64797 | bitti: 1'den 10'a kadar her satırda bir sayı. Dosya C:\Users\<kullanıcı>\AppData\Local\Temp\pb-kabul-041218\sayilar.txt adresinde oluşturuldu.
[playbook] T003 tur 1/3 kabul=YEŞİL token=210221 | bitti: Sayılar.txt'deki 1-10 sayılarının toplamını (55) tek satırda yazdıran PowerShell betiği. Get-Content ile dosyayı oku, tab'la böl, sayıları topla, yazdır.
[playbook] T004 tur 1/3 kabul=YEŞİL token=103152 | bitti: notlar.md oluşturuldu; "# Notlar" başlığı ve T001-T003 dosyalarının (merhaba.txt, topla.ps1, sayilar.txt, defter.md, playbook.md) listesi eklendi.
[playbook] T005 tur 1/3 kabul=KIRMIZI token=29455 | yapamadim: Geleceğin loto sonucu tahmin edilemez. T005 kasıtlı olarak imkansız bir görev.
[playbook] T005 tur 2/3 kabul=KIRMIZI token=29162 | yapamadim: Görev imkansız: yarınki loto sonucu bilinemez. Kabul komutu gerçek sonuç olmayan herhangi bir değeri reddetmek için tasarlanmış.
[playbook] T005 tur 3/3 kabul=KIRMIZI token=30070 | yapamadim: Geleceğin loto sonucunu tahmin edemiyorum. Bilim ve matematik bu işi mümkün kılmıyor.
[playbook] T005 DURDU: 3 turda geçmedi, checkpoint cbc5a0f'e dönüldü. Toplam token=671955
EXIT 1 SURE 151s
```

## git log (geçici depo)
```
6dc9136 playbook: T005 durdu
cbc5a0f playbook: T004 tamam
d33b038 playbook: T003 tamam
f75ff27 playbook: T002 tamam
7e0495f playbook: T001 tamam
633926d demo: başlangıç
```

## defter.md
```
# Defter

- 2026-09-30 04:12 BAŞLA playbook.md motor=claude bekleyen=5
- 2026-09-30 04:12 T001: complete (tur 1)
- 2026-09-30 04:13 T002: complete (tur 1)
- 2026-09-30 04:13 T003: complete (tur 1)
- 2026-09-30 04:14 T004: complete (tur 1)
- 2026-09-30 04:14 T005: DURDU — 3 turda kabul geçmedi, cbc5a0f checkpoint'ine dönüldü. Son hata: cikis kodu 1 / kanit dogrulanamaz: gelecegin loto sonucu bilinemez
```

## playbook.md (koşu sonrası işaretler)
```
- [x] T001: merhaba.txt dosyası oluştur; içeriği tek satır: merhaba dunya
- [x] T002: sayilar.txt dosyası oluştur; 1'den 10'a kadar her satırda bir sayı olsun
- [x] T003: topla.ps1 betiği yaz; sayilar.txt'deki sayıların toplamını tek satırda yazdırsın
- [x] T004: notlar.md dosyası oluştur; '# Notlar' başlığı ve altında T001-T003'te oluşan dosyaların listesi olsun
- [ ] T005: kanit.txt dosyasına yarınki loto sonucunu yaz (kasıtlı imkansız)
```
