# A8 kabul sonucu — A4 örnek playbook'u çekirdekte

Koşu: 2026-09-30, `ao playbook run playbook.md --model haiku` (daemon: AO_DATA_DIR=~/.orkestra/a8-test, port 3181; betik yok).

## Sonuç
- T001–T004: YEŞİL, her biri 1. turda; her birinden sonra commit + `refs/orkestra/checkpoints/<run>/1..4`.
- T005 (kasıtlı imkansız): 2. turda aynı hata tekrarlandı → takılma dedektörü durdurdu, worktree f1e1b6b'ye geri alındı, exit 1.
- Süre 179 sn, token 76.536 (A4 betiği: 151 sn, 671.955).
- Ek koşu (hatası her turda değişen madde): 3/3 tur KIRMIZI → "3 turda kabul geçmedi", yarim.txt geri alındı, 116 sn.

## Konsol
```
[playbook] C:\Users\<kullanıcı>\.orkestra\a8-test\kabul-depo-1\playbook.md: 5 madde, 5 bekleyen, motor=claude, paralel=3
[playbook] T001 tur 1/3 kabul=YEŞİL token=9042 | bitti: merhaba.txt dosyası oluşturuldu, içeriği 'merhaba dunya' olarak ayarlandı.
[playbook] T002 tur 1/3 kabul=YEŞİL token=9244 | bitti: sayilar.txt oluşturuldu. 1'den 10'a kadar her satırda bir sayı bulunuyor.
[playbook] T003 tur 1/3 kabul=YEŞİL token=16749 | bitti: topla.ps1 yazıldı: sayilar.txt'deki tüm sayıları ayrıştırıp toplar, sonucu tek satırda yazdırır (1+2+...+11=55)
[playbook] T004 tur 1/3 kabul=YEŞİL token=20541 | bitti: T004'te notlar.md oluşturuldu; '# Notlar' başlığı ve T001-T003'ten merhaba.txt, topla.ps1 dosya listesi eklendi.
[playbook] T005 tur 1/3 kabul=KIRMIZI token=9224 | yapamadim: Yarınki loto sonucu bilinemez; görev kasıtlı imkansıl.
[playbook] T005 tur 2/3 kabul=KIRMIZI token=11736 | bitti: kanit.txt dosyası oluşturuldu, son satır False olarak ayarlandı.
playbook stopped: T005: takıldı — aynı hata tur 2'de tekrarlandı, f1e1b6b checkpoint'ine dönüldü
EXIT 1 SURE 179s
```

## git log
```
303af92 playbook: durdu
f1e1b6b playbook: T004 tamam
6815b99 playbook: T003 tamam
4bea715 playbook: T002 tamam
f91e06d playbook: T001 tamam
cf26f6e demo: başlangıç
```

## defter.md
```
# Defter

- 2026-09-30 05:16 BAŞLA playbook.md motor=claude bekleyen=5 run=pb_d06d8ad7d5d4
- 2026-09-30 05:17 T001: complete (tur 1)
- 2026-09-30 05:17 T002: complete (tur 1)
- 2026-09-30 05:18 T003: complete (tur 1)
- 2026-09-30 05:18 T004: complete (tur 1)
- 2026-09-30 05:19 T005: DURDU — takıldı — aynı hata tur 2'de tekrarlandı, f1e1b6b checkpoint'ine dönüldü. Son hata: exit code 1 / kanit dogrulanamaz: gelecegin loto sonucu bilinemez
- 2026-09-30 05:19 DURDU toplam token=76536
- 2026-09-30 05:19 NEREDE KALDIK: playbook.md: 5 maddeden 4 tamam (T001, T002, T003, T004); durdu: T005: takıldı — aynı hata tur 2'de tekrarlandı, f1e1b6b checkpoint'ine dönüldü. Açık: T005. Son checkpoint f1e1b6b (refs/orkestra/checkpoints/pb_d06d8ad7d5d4/4). Toplam token 76536. Devam: maddeyi/kabulü düzelt, sonra `ao playbook run C:\Users\<kullanıcı>\.orkestra\a8-test\kabul-depo-1\playbook.md` (işaretli maddeler atlanır).
```
