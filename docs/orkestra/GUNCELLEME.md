# orkesterHAN — Aylık upstream güncellemesi (A11)

orkesterHAN, `Untrivial-ai/agent-orchestrator`'ın yerel fork'u. Upstream'i ayda bir, elle alırız. Otomatik güncelleme
kapalıdır ve öyle kalmalı (upstream installer'ı orkesterHAN'ı ezmez ama AO sürümü kurar).

Yerel klonda upstream'i `upstream` adıyla ekle (`git remote add upstream https://github.com/Untrivial-ai/agent-orchestrator`). Güvenlik için bir kez:
`git remote set-url --push upstream no_push` (upstream'e yanlışlıkla push'u imkânsız kılar).

## 0. Hazırlık (10 dk)

```powershell
cd orkesterHAN
git status                          # temiz olmalı
git fetch upstream --prune
git log --oneline birlesik..upstream/main | Measure-Object   # kaç commit geliyor
git diff --stat $(git merge-base birlesik upstream/main) upstream/main | Select-Object -Last 1
```

- Taban kaydı: fork tabanı `e1c3c706e`; her güncellemede yeni tabanı PATCHES.md başına yaz.
- Önce **tabanın kırmızılarını** kaydet (GELISTIRICI.md §4): güncellemeden sonra yeni kırmızıyı bunlardan ayırırsın.

## 1. Rebase mi, merge mi?

- **Önerilen: güncelleme dalında merge.** `birlesik` birçok alt dal birleştirmesi içerir; rebase bu merge'leri düzleştirir ve
  çakışmayı her commit için tekrar tekrar çözdürür.

```powershell
git switch -c guncelleme-2026-11 birlesik
git merge --no-ff upstream/main -m "merge: upstream <tarih> (<kısa sha>)"
```

- Rebase yalnız yama yığını küçük ve doğrusal olsaydı mantıklıydı. Tercih edersen: `git rebase --rebase-merges upstream/main`
  ayrı bir dalda; `birlesik`'e dokunma.
- Çakışma çözümünden sonra dalı test et (§4), geçince `birlesik`'e fast-forward: `git switch birlesik; git merge --ff-only guncelleme-2026-11`.

## 2. Çakışma sıcak noktaları

Upstream bu dosyaları sık değiştirir; orkesterHAN da buralara küçük kanca koydu. Çözerken **upstream'in yeni kodunu al,
orkesterHAN kancasını yeniden uygula** (PATCHES.md'deki satır tarifleri kılavuz):

| Dosya | orkesterHAN'ın koyduğu |
|---|---|
| `backend/internal/daemon/daemon.go` | codexslots registry + kuyruk, ccusage, playbook (`StopAll` 30 sn), voice (`Preload`), kredi kablolaması |
| `backend/internal/session_manager/manager.go` | `orkestra` alanı, `Spawn` slot seçimi, `runtimeEnv` `CODEX_HOME` |
| `backend/internal/httpd/api.go`, `controllers/dto.go`, `controllers/sessions.go` | yeni API bağımlılıkları, `codexSlot`/`queued`, 202 |
| `backend/internal/httpd/apispec/specgen/build.go`, `openapi.yaml`, `frontend/src/api/schema.ts` | yeni uçlar — elle birleştirme, **sonra üret** (§3) |
| `backend/internal/config/config.go`, `cli/start.go`, `cli/root.go` | `~/.orkestra`, 3101, indirme silindi, orkesterHAN başlığı |
| `backend/internal/storage/sqlite/migrations/` | orkesterHAN 9000+; upstream numaraları çakışmaz. `migrate_burned_versions_test.go` ledger'ına dikkat |
| `frontend/src/main.ts` | telemetri off, upstream kapısı, widget, medya izni, UTF-8 akış, `~/.orkestra`, port |
| `frontend/forge.config.ts`, `package.json`, `package-lock.json` | marka, exe/appId, `uiohook-napi`, release repo |
| `frontend/src/renderer/i18n/*.json` | `tr.json` + tüm dillere eklenen anahtarlar (usage, mascot, voice, codexQueue...) |
| `components/Sidebar.tsx`, `ShellTopbar.tsx`, `routes/_shell.tsx`, `HomePage.tsx`, `routeTree.gen.ts` | Kullanım girişi, maskot dock, kuyruk bildirimi, ana ekran |
| `src/shared/ui-locale.ts`, `lib/theme.ts` | Türkçe ve koyu varsayılan |

Kilit dosyaları: `package-lock.json` çakışırsa upstream'inkini al, sonra `cd frontend; npm install` ile orkesterHAN
bağımlılıklarını (`uiohook-napi`) geri ekle. `go.sum` çakışırsa `cd backend; go mod tidy`.

## 3. Çakışmadan sonra üret

```powershell
npm run api:spec      # openapi.yaml
npm run api:ts        # frontend/src/api/schema.ts
```

`routeTree.gen.ts` çakışırsa elle çözme: `vite.renderer.config.ts`'teki TanStack router eklentisi onu `npm run dev` / derleme
sırasında yeniden üretir; üretilen dosyayı commit'le.

## 4. PATCHES.md kontrol listesi (her bölüm için işaretle)

- [ ] §1 Ayrı dizin/port: `~/.orkestra`, 3101/3102, pipe adları (`runfile/pipename.go`) — `grep -rn '"\.ao"' backend frontend/src` yeni yerde `~/.ao` var mı?
- [ ] §2 Telemetri: yeni telemetri/analitik çağrısı eklendi mi? Varsayılan `off` mu? PostHog/Sentry anahtarı boş mu?
- [ ] §3/§12-O3 Upstream istekleri: yeni `api.github.com` / `raw.githubusercontent.com` / updater kodu kapının arkasında mı?
- [ ] §4 Marka: yeni "Agent Orchestrator"/"AO" arayüz metinleri (en.json'da yeni anahtar → tr.json çevirisi).
- [ ] §6 codexslots: `SpawnConfig`, `runtimeEnv`, spawn hata eşlemesi hâlâ kancalı mı? Codex app-server protokolü değişti mi (`reader.go`)?
- [ ] §7 Kullanım: ccusage yolu, `/usage` rotası.
- [ ] §8/§12 Playbook: codex `exec` bayrakları hâlâ geçerli mi (`--ignore-user-config`, `--ephemeral`, `--output-schema`, `-c windows.sandbox`)?
- [ ] §9/§14 Maskot/widget: `preload.ts` köprüsü, `main.tsx` widget dalı, `mascot-store`.
- [ ] §11 Ses: DTO (`starting`), `voiceSvc.Preload`, medya izni.
- [ ] §12 Türkçe: yeni anahtarların hepsi `tr.json`'da (kapsama testi zaten yakalar).
- [ ] §13 Cila: ana ekran, tema, logo dosyaları upstream'de yeniden adlandırıldı mı?
- [ ] Migration: upstream yeni numaralar ekledi; `9001` hâlâ en yüksek orkesterHAN numarası ve goose `WithAllowMissing` açık mı?
- [ ] PATCHES.md başındaki taban sha'sı güncellendi.

## 5. Test ve duman

1. `cd backend; go build ./... ; go vet ./...; go test ./...` → başarısız adları taban listesiyle karşılaştır.
2. orkesterHAN paketleri tek tek: `go test ./internal/service/codexslots/ ./internal/service/playbook/ ./internal/service/voice/ ./internal/service/ccusage/ ./internal/httpd/controllers/ -run 'Codex|Playbook|Voice|Ccusage'`.
3. `cd frontend; npm run typecheck; npm test` (yavaşsa `--maxWorkers=2`).
4. Gerçek ses: `$env:ORKESTRA_VOICE_INTEGRATION=1; go test ./internal/service/voice -run TestRealWhisper -v` (ısıtma < 2 dk, ilk dikte < 10 sn).
5. Dev uygulama: `cd frontend; npm run dev` → Türkçe arayüz, Kullanım 3 slot, maskot durumu, widget sürükle/konum, ses balonu,
   küçük bir playbook (`--engine codex --slot auto` tek madde YEŞİL), kurulu AO'nun (port 3001) etkilenmediği.
6. Gerekirse installer (GELISTIRICI.md §5) ve `.orkbuild/smoke-final.cjs` duman testi.
7. PATCHES.md'ye "Güncelleme <tarih>" bölümü: gelen upstream aralığı, çözülen çakışmalar, yeni taban kırmızıları.
