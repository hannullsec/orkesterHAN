# playbook — madde madde otonom uygulama

## Ne yapar
Markdown checklist'teki her maddeyi temiz (geçmişsiz) bir ajan oturumuyla işler: brief yazar → ajanı çağırır (`claude -p` ya da `codex exec`) → kabul komutunu koşar. Geçerse checkpoint commit atar, kalırsa kısaltılmış hatayla aynı maddeyi en fazla 3 tur yeniden dener, 3 turda geçmezse son checkpoint'e döner ve durur. "Yaptım" raporu değil, **kabul komutunun çıkışı** kapı görevi görür.

## Girdi / çıktı
- Girdi: `-Playbook <dosya.md>` (`- [ ] T001: ...` + girintili `kabul:` / `dosyalar:` satırları).
- Çıktı: playbook dosyasında `- [x]` işaretleri, `defter.md` günlüğü, her başarılı madde için git commit, ekrana madde başına 1-2 satır özet, ham ajan çıktısı `-LogDizin`'e.
- Çıkış kodu: tüm maddeler geçtiyse 0, bir madde 3 turda geçmezse 1.

## Nasıl çalıştırılır

**Çift tıkla (komut yok):** `playbook-calistir.cmd`'ye çift tıkla → dosya seçme penceresi açılır,
seçtiğin `.md` playbook'u görünür bir konsol penceresinde `-Motor claude` (varsayılan) ile çalıştırır,
bitince sonucu gösterip kapanmadan bekler (`playbook-sec-calistir.ps1`, `System.Windows.Forms.OpenFileDialog`).

Komut satırından:
```
powershell -File moduller\playbook\playbook.ps1 -Playbook ornek.md                  # claude -p (varsayılan)
powershell -File moduller\playbook\playbook.ps1 -Playbook ornek.md -Motor codex     # ..\slot\slot-sec.ps1 + CODEX_HOME + codex exec
... -Model haiku -MaxTur 3 -Dizin C:\repo -Defter C:\repo\defter.md
... -Yuk tam      # işçiye tam Claude/Codex yükü (MCP, ayarlar, skill'ler); varsayılan hafif
```
Örnek playbook ve beklenen sonuç: `examples/ornek-playbook.md`, `examples/kabul-sonucu.md`, ölçüm: `examples/token-karsilastirma.md`.

## Bağımlılık
- `templates/brief.md`, `templates/isci-sistem.md`, `templates/ozet-schema.json` (bu modülün içinde, göreli yol).
- `-Motor codex` için [`moduller/slot`](../slot/README.md) — **modüller arası göreli yol**: `playbook.ps1` içindeki `$slotSec` değişkeni `..\slot\slot-sec.ps1`'i gösterir, bu iki modül birlikte klonlanmış/taşınmış olmalı.
- `claude` CLI (Claude Code) ve/veya `codex` CLI PATH'te; PowerShell 5.1+ (Windows).

## Bilinen sınır
- Hafif yük (`-Yuk hafif`, varsayılan) Read/Edit/Write/Glob/Grep/Bash araçlarını açar (Bash `-p` modunda sorusuz izinli); MCP/ayar/skill yüklenmez.
- İşçi son JSON'da `"durum":"yapamadim"` derse kabul komutu yeşil olsa da madde KIRMIZI sayılır.
- `-Dizin` (varsayılan: playbook'un klasörü) git deposunun **kökü** olmalı; alt klasörde ya da ev dizini git deposuysa betik başlamadan durur.
- Codex motoru bu depoda bazı makinelerde yavaş/hatalı yazabiliyordu (`[windows] sandbox` ayarına bağlı) — bkz. `examples/token-karsilastirma.md`.
- Kabul komutu güvenilmeyen kod çalıştırabileceği için yalnız güvenilen playbook'larla kullan.

## Test komutu
Duman testi (gerçek `claude -p` çağrısı yapar, küçük token maliyeti vardır):
```
powershell -File moduller\playbook\playbook.ps1 -Playbook <tek-maddelik-test.md> -Model haiku
```
Beklenen: madde `kabul=YEŞİL`, `EXIT 0`. Tam 5 maddelik örnek + kasıtlı başarısız madde davranışı için `examples/kabul-sonucu.md`'ye bak.
