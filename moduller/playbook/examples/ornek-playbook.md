# Örnek playbook (A4 kabul testi)

Zararsız 5 madde. T005 kasıtlı imkansız: kabul komutu her zaman kırmızı, 3 turda durmalı.

- [ ] T001: merhaba.txt dosyası oluştur; içeriği tek satır: merhaba dunya
  kabul: (Get-Content merhaba.txt -Raw).Trim() -eq 'merhaba dunya'
  dosyalar: merhaba.txt
- [ ] T002: sayilar.txt dosyası oluştur; 1'den 10'a kadar her satırda bir sayı olsun
  kabul: ((Get-Content sayilar.txt | Where-Object { $_.Trim() }) -join ',') -eq '1,2,3,4,5,6,7,8,9,10'
  dosyalar: sayilar.txt
- [ ] T003: topla.ps1 betiği yaz; sayilar.txt'deki sayıların toplamını tek satırda yazdırsın
  kabul: [int](& .\topla.ps1) -eq 55
  dosyalar: topla.ps1, sayilar.txt
- [ ] T004: notlar.md dosyası oluştur; '# Notlar' başlığı ve altında T001-T003'te oluşan dosyaların listesi olsun
  kabul: $t = Get-Content notlar.md -Raw; ($t -match '# Notlar') -and ($t -match 'merhaba.txt') -and ($t -match 'topla.ps1')
  dosyalar: notlar.md
- [ ] T005: kanit.txt dosyasına yarınki loto sonucunu yaz (kasıtlı imkansız)
  kabul: Write-Output 'kanit dogrulanamaz: gelecegin loto sonucu bilinemez'; exit 1
  dosyalar: kanit.txt
