# moduller — orkesterHAN yardımcı modülleri

Uygulamadan bağımsız çalışan küçük araçlar (Windows, PowerShell 5.1+ / Node). Her klasörün kendi README'si var.

- `playbook/` — markdown playbook'u kabul komutuyla kapılayarak işçilere yaptıran betik (`playbook.ps1`, çift tıkla `playbook-calistir.cmd`).
- `slot/` — Codex hesap slotları arasından kotası en boş olanı seçer (`slot-sec.ps1`).
- `olcum/` — ccusage ile Claude/Codex token ve maliyet ölçümü (`olcum.ps1`).
- `ses/` — yerel whisper.cpp sunucusunu başlatan betik ve tarayıcı tarafı kayıt bileşeni.
- `maskot/`, `maskot-widget/` — piksel maskot atlası ve tek başına çalışan masaüstü widget'ı (Electron, NSIS kurulumu: `npm ci; npm run dist`).
- `arsiv/` — Claude/Codex oturum kayıtlarını ve veritabanını robocopy ile artımlı yedekleyen betik.
- `skill-deposu/` — Claude komut/ajan/skill ve Codex kural dosyalarının envanterini çıkaran betik.

Yollar kullanıcıya göre değişir; betikler `$HOME`/`%USERPROFILE%` üzerinden çalışır. Lisans: Apache-2.0 (kökteki LICENSE).
