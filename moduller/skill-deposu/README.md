# skill-deposu — skill/kural envanteri

## Ne yapar
`~/.claude/commands`, `~/.claude/agents`, `~/.claude/skills` ve `~/.codex/rules` altını tarar; her dosya için ad, amaç (frontmatter `description:` ya da ilk metin satırı) ve son commit (kendi git deposundan) çıkarıp tek bir `INDEX.md` üretir. **Skill/kural dosyalarının kendisini kopyalamaz** — onlar `~/.claude` ve `~/.codex/rules` git depolarında kalır; bu yalnız bir okuma/envanter katmanıdır.

## Girdi / çıktı
- Girdi: `-ClaudeDizin` (varsayılan `~/.claude`), `-CodexKuralDizin` (varsayılan `~/.codex/rules`).
- Çıktı: `-Cikti` (varsayılan: betiğin yanındaki `INDEX.md`, **git'e girmez** — bkz. kök `.gitignore`, çünkü makineye/zamana özel ve kullanıcı adı gibi kişisel yol bilgisi içerir) — `| yer | ad | amaç | son commit |` tablosu.

## Nasıl çalıştırılır
```
powershell -File moduller\skill-deposu\skill-indeks.ps1
powershell -File moduller\skill-deposu\skill-indeks.ps1 -Cikti C:\rapor.md
powershell -File moduller\skill-deposu\skill-indeks.ps1 -ClaudeDizin D:\.claude -CodexKuralDizin D:\.codex\rules
```

## `/ders` döngüsü nasıl çalışır (bu envanterin okuduğu kaynak)
`~/.claude/commands/ders.md` komutu, bir dersi ("X oldu, Y olmalıydı") kalıcı kurala çevirir:
1. Dersi tek, kontrol edilebilir cümleye indirger.
2. En ucuz basamağı seçer (aşağıdan yukarı): sert kural (`~/.codex/rules/default.rules` ya da proje `.codex/rules/*.rules`) → amele kuralı (proje `AGENTS.md`) → beyin kuralı (proje `CLAUDE.md`) → proje olgusu (`PLAN.md`) → kalıcı bellek (Claude memory). Sert kural yazılabiliyorsa her zaman o seçilir.
3. Kısa, emir kipinde yazar; var olan satırı genişletir, yeni satır eklemez.
4. Yazdığı dosyayı satır satır budar (`AGENTS.md` ≤ 40, `CLAUDE.md` ≤ 50 satır) — "bu satır olmasa hata yapılır mı?" sorusuyla.
5. Doğrular: `.rules` için `codex execpolicy check`, Claude hook'u için `guard-bash.sh`.
6. Sürümler: `.rules`/global Codex kuralı değiştiyse önce `kural-esitle.sh` (3 slotu eşitler), sonra `~/.codex/rules` içinde commit; `~/.claude` altı değiştiyse orada commit. Proje dosyaları (`AGENTS.md`/`CLAUDE.md`/`PLAN.md`) kullanıcıya bırakılır.

Bu yüzden `~/.claude` ve `~/.codex/rules` **kendi git geçmişine sahip ayrı depolardır**; `skill-indeks.ps1`'in "son commit" sütunu doğrudan bu `/ders` commit geçmişini okur — bir kuralın ne zaman, hangi derste eklendiğini gösterir.

## `evals` nasıl çalışır
Bazı skill/komutlar için `~/.claude/evals/<isim>/evals.json` altında senaryo listesi tutulur (skill-creator `evals.json` biçimi: `prompt`, `expected_output`, `expectations[]`). Bir komut/skill değiştirildiğinde eski sürüm (`git show HEAD~N:commands/x.md`) ile yeni sürüm aynı senaryolarda, atılabilir bir test deposunda (git init'li, küçük bir proje) koşulur; sonuç transcript + `git diff` üzerinden karşılaştırılır, kötüleşen sürüm commit edilmez. Örnek: `~/.claude/evals/codex/evals.json` (3 senaryo: devretme, "yaptım" raporuna güvenmeme, ≤3 paralel iş sınırı).

## Bağımlılık
PowerShell 5.1+, `git` PATH'te (her taranan dosya için nearest `.git` kökü bulunup `git log` çağrılır). Taranan dizinler bu makinede mevcut olmalı (yoksa o bölüm sessizce atlanır).

## Bilinen sınır
- Yalnız `commands/*.md`, `agents/*.md`, her yerdeki `SKILL.md`, `rules` dizinindeki `*.md`/`*.rules` dosyalarını okur; başka uzantı/konumdaki özel skill biçimlerini tanımaz.
- "Amaç" sütunu frontmatter `description:` yoksa dosyanın ilk metin satırına düşer — bazı `.rules` dosyalarında bu bir yorum satırı olabilir, insan gözüyle kontrol gerekir.
- `git log` çağrısı dosya başına bir kez çalışır; çok sayıda dosyada (yüzlerce) yavaşlayabilir.

## Test komutu
```
powershell -File moduller\skill-deposu\skill-indeks.ps1
```
Beklenen: `skill-indeks: <N> kayit -> ...\INDEX.md`, exit 0, `INDEX.md` içinde `commands`/`agents`/`skills`/`codex-rules` satırları ve her satırda Türkçe karakterlerin bozulmadan göründüğü bir tablo.
