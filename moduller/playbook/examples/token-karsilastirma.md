# Token karşılaştırması — işçi oturum yükü (A4 iyileştirme)

Test: `examples/ornek-playbook.md` (5 madde, T005 kasıtlı imkansız), motor claude, `-Model haiku`, PS 5.1, insansız.
Token = `claude -p --output-format json` usage toplamı (input + output + cache yazma + cache okuma), betiğin kendi sayımı.

## Claude: tam ve hafif (`-Yuk`, varsayılan hafif)

| Madde | Tam: tur / token | Hafif: tur / token |
|---|---|---|
| T001 | 1 / 64.203 | 1 / 8.816 |
| T002 | 1 / 64.544 | 1 / 8.337 |
| T003 | 2 / 715.006 (209.160 + 505.846) | 1 / 14.135 |
| T004 | 1 / 209.729 | 1 / 14.178 |
| T005 (imkansız) | 3 / 94.542 → durdu | 3 / 83.533 → durdu |
| **Toplam** | **1.148.024**, 260 sn | **128.999**, 281 sn |

İşlev aynı: iki ayarda da T001–T004 yeşil + commit, T005 3 turda durdu, T004 checkpoint'ine dönüldü.
Geçen madde başına ortalama: tam 263k → hafif 11k (T003'teki fazladan tur hariç tutulsa bile 113k → 11k).

Tek çağrı taban yükü ("sadece OK yaz"):

| Ayar | Token |
|---|---|
| eski: `--allowedTools Read,Edit,Write,Glob,Grep` | 29.550 |
| + `--tools Read,Edit,Write` (yalnız) | 33.803 |
| + `--strict-mcp-config` | 10.750 |
| + `--setting-sources project` | 10.431 |
| + `--disable-slash-commands` | 10.409 |
| + `--system-prompt-file templates/isci-sistem.md --exclude-dynamic-system-prompt-sections --no-session-persistence` | **3.612** |

`--bare` elendi: OAuth/keychain okumaz, Max aboneliğiyle çalışmaz.
Not: bu ölçümden sonra hafif işçiye Glob/Grep/Bash eklendi (fayda testi: klasör tarama ve xlsx okuma olmadan iş yapılamıyordu); taban yük biraz artar. Kabul komutunu yine betik koşar.

## Codex: çalışıyor ama pahalı (ilk ölçümde ENGELLİ idi)

**Güncel (2026-10-01 modül testi):** `-Motor codex` PS 7'de slot 1 ve 2'de YEŞİL: tek dosyalık madde 63–71k token, ~26 sn
(claude hafif ~9k). Unelevated sandbox'ta `apply_patch`/`exec_command` yazma araçları düşüyor, model `pwsh Set-Content`'e
dönünce yazıyor — doğru ama yavaş/pahalı. PS 5.1 + UTF-8 konsoldaki "uygun codex slotu yok" hatası düzeltildi.
Aşağıdaki tablo ilk (eski config'li) ölçümdür.

Bu makinede `codex exec -s workspace-write` dosya yazımı sorunlu: tek dosya yazımı ~8 dk / 275k token (varsayılan config).
Denenen hafif ayarlar yazmayı bozdu:

| Ayar | Token | Süre | Dosya yazıldı mı |
|---|---|---|---|
| varsayılan | 275.451 (265.728 önbellek) | 481 sn | evet |
| `--ignore-user-config --ephemeral` + low reasoning | 273.273 | 202 sn | hayır (sandbox salt-okunur) |
| `--ephemeral`, low, `mcp_servers.node_repl.enabled=false` | 99.368 | 248 sn | hayır |
| `--ephemeral`, low | 167.168 | 229 sn | hayır (file_change error) |
| "sadece OK yaz" taban: varsayılan / `--ignore-user-config` | 17.294 / 14.370 | 6–8 sn | — |

Sebep: `--ignore-user-config` `[windows] sandbox = "elevated"` ayarını da düşürüyor; varsayılan config'le de yazma yavaş ve hatalı.
Kullanıcı `~/.codex*/config.toml` `[windows]` sandbox ayarını düzeltince codex tam/hafif 5 maddelik test yeniden koşulacak.
Şimdilik codex hafif = yalnız `--ephemeral`. Codex token sayımı `--json` usage'a çevrildi (önbellekli input dahil, claude ile kıyaslanabilir).
