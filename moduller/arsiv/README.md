# arsiv — oturum + veritabanı yedeği

## Ne yapar
Claude/Codex oturum kayıtlarını (`~/.claude/projects`, `~/.codex[-N]/sessions`) `robocopy /E` ile artımlı kopyalar (kaynaktan silinen dosya yedekte **kalır** — Claude'un 30 günlük temizliğine karşı) ve AO'nun SQLite veritabanının WAL-güvenli bir online yedeğini alır (`PRAGMA integrity_check` ile doğrular). **Elle çalıştırılır, zamanlanmış görev kurmaz.**

## Girdi / çıktı
- Girdi: yok; kaynaklar betik içinde sabit (`~/.claude/projects`, `~/.codex[-2/-3]/sessions`, `~/.ao/data/ao.db`).
- Çıktı: `C:\OrkestraArsiv\oturumlar\<kaynak>\` altında ayna kopya, `C:\OrkestraArsiv\ao-db\ao-<zaman damgası>.db`, `C:\OrkestraArsiv\log\yedek-<zaman damgası>.log`. 14 günden eski `ao-*.db` yedekleri otomatik silinir (yalnız kendi ürettikleri).
- Çıkış kodu: hatasızsa 0, robocopy rc≥8 ya da db bütünlük hatası varsa 1.

## Nasıl çalıştırılır
```
powershell -File moduller\arsiv\yedek.ps1
```
Hedef kök varsayılan `C:\OrkestraArsiv`; başka hedef için `-Kok D:\Arsiv`. Günlük `<Kok>\log\yedek-*.log` (UTF-8, Türkçe yol adları bozulmaz).

## txcript — arama ve aktarım (ayrı araç, bu modülün parçası değil)
`C:\OrkestraArsiv\bin\txcript.exe`, yedeklenen/yerel oturumları (claude_code, codex, cursor, vb. tüm harness'lar) arar ve taşır:
```
txcript list                                  # tüm harness'larda oturumları listele, en yeni önce
txcript query "<arama metni>"                 # oturum içeriğinde ara (etkileşimli seçici veya desen)
txcript export --cache C:\OrkestraArsiv\txcript-cache ...   # oturumu Simple interchange belgesine yaz
txcript continue <oturum>                     # bir oturumu sürdür, harness'ını başlat
```
`--cache <yol>` verilirse yalnız değişen oturumlar yeniden taranır (önbellek olmadan her çağrıda tüm oturumlar baştan okunur).

## Bağımlılık
`robocopy` (Windows yerleşik), `python` + stdlib `sqlite3` (db yedeği için), `txcript.exe` (ayrı indirilir, bu repoya **kopyalanmaz**).

## Bilinen sınır
- **İkili/büyük dosyalar bu repoya konmaz**: `txcript.exe` ve onun arama önbelleği (`txcript-cache`, ~240 MB) yalnızca `C:\OrkestraArsiv` altında yerel kalır; repo yalnızca `yedek.ps1` betiğini ve bu kullanım notunu taşır.
- Gece/otomatik yedek kapalı (kullanıcı kararı); yalnız elle çalıştırılır.
- Kaynak yollar Windows kullanıcı dizinine göre sabit; başka makinede `$Kaynaklar` elle güncellenmeli (hedef için `-Kok`).

## Test komutu
```
powershell -File moduller\arsiv\yedek.ps1
```
Beklenen: her kaynak için `OK <ad> rc=<0-7>` (robocopy 0-7 = başarı aralığı), `OK db -> ... integrity=ok`, sonda `BITTI: hatasiz`, exit 0.
