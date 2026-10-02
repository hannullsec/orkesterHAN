# Changelog

All notable changes to orkesterHAN. Format based on [Keep a Changelog](https://keepachangelog.com/);
versions follow [SemVer](https://semver.org/). Detailed, file-by-file notes (Turkish) are in [PATCHES.md](PATCHES.md).

## [1.0.0] — 2026-10-01

First public release. Based on Agent Orchestrator `e1c3c706e` (Apache-2.0).

### Added
- **Codex account slots** — up to three Codex homes (`~/.codex`, `~/.codex-2`, `~/.codex-3`); each new Codex worker is
  assigned to the slot with the most quota left (read via `codex app-server`, no token refresh), with a short penalty to
  spread back-to-back spawns. Full slots are skipped until reset; out-of-credit slots are detected from provider errors
  and retried after 6 h; when every slot is full the task is queued (de-duplicated) and starts automatically.
  `--slot auto|1|2|3` on `spawn`, `GET /api/v1/codex-slots`.
- **Playbooks with an acceptance gate** — markdown task lists run item by item in fresh workers; an item is done only when
  its `kabul:` command passes; up to 3 rounds, checkpoints, cancel, rollback, `[P]` parallel items, `bagimli:`
  dependencies, `<!-- HITL -->` human stops. CLI `playbook run|status|list|next|cancel`, HTTP `/api/v1/playbook-runs`.
- **Usage page** — per-slot 5-hour/weekly quota bars and 7-day token/cost tables for Claude and every Codex slot (ccusage).
- **Local voice dictation** — whisper.cpp child process, warmed up at daemon start, push-to-talk `Ctrl+Space`,
  60 s recording cap and transcription timeout; text is inserted, never auto-sent.
- **Pixel mascot** with 8 states and a **desktop widget** (frameless, always-on-top, tray, position memory,
  approve-before-send voice note bubble on `Ctrl+Alt+Space`).
- **Settings › General › "Stop running agents on quit"**.
- **Turkish UI** as the default language (all upstream languages kept).
- **Helper modules** in `moduller/`: standalone mascot widget (NSIS installer), playbook runner, slot picker, usage
  meter, voice launcher, archive script, skill index.
- New **green-on-black theme** as the default dark palette, monospace headings, new logo and app icon.

### Changed
- Product name **orkesterHAN**, version **1.0.0**, installer `orkesterHAN Setup 1.0.0.exe`.
- Runs side by side with upstream AO: data in `~/.orkestra`, port `3101` (dev `3102`), app id `dev.orkestra.desktop`,
  deep link `orkestra-app://`, separate pipe names.
- Project ids from Turkish folder names are transliterated to ASCII (`Türkçe Proje` → `turkce-proje`).
- Repositories without a remote use the checked-out local branch as default branch.
- Importing a folder without a remote keeps it local by default (creating a GitHub repo is opt-in).
- Usage collection reads sessions from every Codex slot directory.

### Privacy
- Telemetry (PostHog/Sentry) off by default, keys empty.
- No GitHub API calls at startup; owner lists are requested only when you import a GitHub repository.
- Upstream update and feature-build checks disabled (`ORKESTRA_UPSTREAM_UPDATES=on` to opt in); pricing catalog bundled.

### Fixed
- whisper-server no longer survives a killed daemon (Windows job object).
- Microphone is disabled with a reason while voice is warming up; stuck "LISTENING" state removed.
- Mascot shows ERROR when the daemon dies or a spawn is rejected, WAITING while a worker awaits approval, and counts
  playbook workers in WORKING n/m.
- Mascot screen words always fit the 5-glyph screen: long states are shown as short pages in turn
  (AKTİF ↔ 2/3, KAYIT, ONAY?, YENİ ↔ n) instead of a marquee that was often caught cut off.
- Widget close no longer persists `enabled:false`; temp preference files are cleaned up.
- Daemon exit codes shown readably (`4294967295` → `-1 (0xFFFFFFFF)`) and localized.
- Playbook: `[P]` items without `bagimli:` join the first parallel wave; a worker that reports "could not do it" fails
  the item even if the acceptance command is green; diverged repos get a `git merge` hint instead of `--ff-only`;
  resume hint uses the app's own CLI path; Codex Windows sandbox mode taken from the slot's `config.toml`.
- Clear error when `CODEX_HOME` points to a missing directory.
- Remaining English strings in the Turkish UI translated.
- UTF-8 handling for non-ASCII Windows user names (paths, shell probe, whisper model path).
- Helper modules: PowerShell 5.1 UTF-8 slot reading, BOM handling, git-root checks in the playbook runner, launcher error
  dialogs, archive script target root.

### Known limitations
See [README › Honest limitations](README.md#honest-limitations).
