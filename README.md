<div align="center">

<img src="assets/brand/orkesterhan-logo-256.png" alt="orkesterHAN logo" width="160" height="160" />

# orkesterHAN

**Claude plans. Codex builds. One local cockpit for both.**

A Windows desktop app that runs Claude Code and several Codex accounts side by side, gates every task behind
a real acceptance command, takes Turkish voice dictation locally and shows what it is doing through a pixel mascot.

[![Release](https://img.shields.io/github/v/release/hannullsec/orkesterHAN?color=00ff41&labelColor=0a0a0a)](https://github.com/hannullsec/orkesterHAN/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-00ff41?labelColor=0a0a0a)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%2F11-00ff41?labelColor=0a0a0a)
![Telemetry: off](https://img.shields.io/badge/telemetry-off-00ff41?labelColor=0a0a0a)
[![Fork of Agent Orchestrator](https://img.shields.io/badge/fork%20of-Agent%20Orchestrator-00ff41?labelColor=0a0a0a)](https://github.com/Untrivial-ai/agent-orchestrator)

**English** · [Türkçe](README.tr.md)

<img src="docs/screenshots/home.png" alt="orkesterHAN home screen" width="860" />

</div>

---

## Why orkesterHAN?

Running one coding agent is easy. Running several — across two vendors and three accounts, without burning your
expensive model on mechanical work and without trusting an agent's own "done" — is not. orkesterHAN is a fork of
[Agent Orchestrator](https://github.com/Untrivial-ai/agent-orchestrator) tuned for exactly that workflow:
**Claude decides, Codex does the typing, a shell command decides whether it worked.**

## Measured advantages

These numbers come from our own field test (4 real tasks × 3 workflows × 2 repeats, October 2026). They are small
samples — they show direction, not statistics.

| | Claude only | **Claude plans, Codex builds** |
|---|---|---|
| Claude cost (4 tasks) | $1.56 | **$0.40 (−74%)** |
| Average quality score | 0.98 | **0.97** (same) |
| Human interventions | 0 | **0** |
| Wall-clock time | 427 s | 877 s (≈2× slower) |

- **−74% Claude spend, same quality.** The trade-off is honest: it is about twice as slow and spends Codex quota instead
  (≈0.5–1.7M Codex tokens per task, ~90% of it cache reads).
- **Automatic multi-account Codex.** Up to three ChatGPT accounts (slots); every new Codex worker goes to the slot with the
  most quota left. Full or out-of-credit slots are skipped; if all are full the task is queued and starts by itself on reset.
- **Local-first, no telemetry.** Analytics and crash reporting are off by default, the app does not call GitHub on
  startup, and update checks against upstream are disabled. The only outbound traffic is your model requests and the
  GitHub actions you trigger yourself.
- **Local Turkish voice dictation.** whisper.cpp runs on your machine; audio and text never leave it. Text is inserted,
  never auto-sent.
- **Mascot widget.** A frameless always-on-top pixel robot shows READY / WORKING n/m / DONE / WAITING / ERROR / QUOTA /
  LISTENING at a glance, with an approve-before-send voice note bubble.

## Screenshots

| Sessions | Usage & quota |
|---|---|
| <img src="docs/screenshots/sessions.png" alt="Sessions" width="420" /> | <img src="docs/screenshots/usage.png" alt="Usage page" width="420" /> |
| **Mascot widget** | **Voice dictation** |
| <img src="docs/screenshots/mascot-widget.png" alt="Mascot widget" width="420" /> | <img src="docs/screenshots/voice.png" alt="Voice dictation" width="420" /> |

## Features

- **Workers in isolated git worktrees** — Claude Code and Codex sessions, each on its own branch, managed from one window
  (everything upstream Agent Orchestrator does: Kanban, review, PR flow, terminals, browser panel).
- **Codex slots** — `~/.codex`, `~/.codex-2`, `~/.codex-3`, each logged in with a different account. Quota is read with
  `codex app-server` (no token refresh), spawns are spread with a short penalty, credit exhaustion is detected and retried
  after 6 h, and a de-duplicated queue holds work when every slot is full.
- **Playbooks with an acceptance gate** — a markdown task list; each item runs in a fresh worker, is "done" only when its
  acceptance command passes, gets at most 3 rounds, checkpoints and can be cancelled or rolled back.
  Independent `[P]` items run in parallel.
- **Usage page** — per-slot 5-hour and weekly quota bars, plus 7-day token/cost tables for Claude and every Codex slot
  (via `ccusage`, offline).
- **Voice** — push-to-talk (`Ctrl+Space`) in any chat box; the model is warmed up at startup so the first dictation takes
  seconds, recordings are capped at 60 s, and the whisper process dies with the daemon.
- **Mascot & desktop widget** — 8 states, tray menu, position memory across monitors, `Ctrl+Alt+Space` voice note.
- **Turkish UI by default** (English and 7 other languages available), green-on-black theme.
- **Runs next to upstream AO** — separate data dir (`~/.orkestra`), port `3101`, app id and deep-link scheme.
- **Helper modules** (`moduller/`) — standalone PowerShell/Node tools: playbook runner, slot picker, usage meter, voice
  launcher, archive script and a standalone mascot widget.

## Installation

1. Download **`orkesterHAN Setup 1.0.0.exe`** from the [latest release](https://github.com/hannullsec/orkesterHAN/releases/latest)
   and run it (per-user install, no admin needed). Verify it with `SHA256SUMS.txt` if you like.
2. Workers need these on your `PATH` (the app itself does not):
   - [Claude Code](https://docs.anthropic.com/en/docs/claude-code) — logged in.
   - [Codex CLI](https://github.com/openai/codex) — `codex login` once per slot:
     `$env:CODEX_HOME="$HOME\.codex-2"; codex login` (repeat for `.codex-3`).
   - Git.
3. Optional — voice: put a [whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases) `whisper-server.exe` in
   `~/.orkestra/voice/bin/cuda/` (or `bin/cpu/`) and a model such as `ggml-large-v3-turbo.bin`
   (or `ggml-small.bin` for CPU) in `~/.orkestra/voice/models/`. Without them the mic button is grey and says why.

> The installer is not code-signed, so Windows SmartScreen may warn on first run ("More info" → "Run anyway").

## Quick start

1. Open orkesterHAN → **Projects › Add project** → pick a git repository.
2. **New task** (`Ctrl+N` or the mascot's pen button) → choose agent (Claude Code / Codex), model and prompt → **Start**.
   Codex workers get a slot automatically.
3. For a multi-step job, write a playbook:

   ```markdown
   - [ ] T001: Add a --json flag to the export command
     kabul: go test ./internal/export/...
     dosyalar: internal/export/export.go
   - [ ] T002: [P] Document the --json flag in README.md
     kabul: Select-String -Quiet -Pattern '--json' README.md
   ```

   (`kabul:` = acceptance command, PowerShell; exit code 0 or `True` passes. `[P]` = may run in parallel.)

   and run it from the CLI shipped with the app:
   `& "<install dir>\resources\daemon\ao.exe" playbook run .\playbook.md`.
4. Watch the **Usage** page and the mascot; hold `Ctrl+Space` to dictate.

Full guide (Turkish): [docs/orkestra/KULLANIM.md](docs/orkestra/KULLANIM.md).

## Architecture

```
Electron shell (frontend/)                    Go daemon (backend/)  127.0.0.1:3101
 ├─ React renderer: sessions, usage,  ◄─HTTP/WS─►  ├─ session manager ── git worktree per worker
 │  playbooks, settings, mascot                    ├─ codexslots ─────── quota read, pick, queue, credits
 ├─ desktop mascot widget window                   ├─ playbook ───────── parser, runner, acceptance gate
 └─ tray, push-to-talk hook                        ├─ voice ──────────── whisper-server child process
                                                   ├─ ccusage / usage ─ token & cost tables
                                                   └─ SQLite  ~/.orkestra/data/ao.db
                                                          │
                              workers:  claude   codex (CODEX_HOME = ~/.codex | ~/.codex-2 | ~/.codex-3)
```

Developer guide, build steps and test commands: [docs/orkestra/GELISTIRICI.md](docs/orkestra/GELISTIRICI.md).
Every change against upstream is listed file by file in [PATCHES.md](PATCHES.md).

## Honest limitations

- **Windows only** is tested. The code still builds for macOS/Linux as upstream does, but nothing here was verified there.
- **Codex path is ≈2× slower** than letting Claude do the work itself; use it when Claude quota matters more than time.
- **Credit exhaustion is detected on failure** — the quota API does not expose credits, so the first failing turn marks
  the slot. Codex sessions in TUI mode are not watched for this; chat and playbook workers are.
- **The slot queue lives in daemon memory**; restarting the daemon drops queued tasks.
- **Voice needs a ~1.5 GB model** you download yourself; warm-up takes ~50 s on a GTX 1650-class GPU.
- **"Light" playbook workers are cheap but weaker** — in our test they failed tasks that needed folder scans or binary files.
- **Not signed, no auto-update.** Install new versions manually from Releases.
- The benchmark above is 4 tasks × 2 repeats on one machine; treat it as an indication, not a guarantee.

## Building from source

```powershell
git clone https://github.com/hannullsec/orkesterHAN; cd orkesterHAN\frontend
npm ci
npm run make     # → out\make\orkesterHAN Setup 1.0.0.exe   (needs Go 1.27+, Node 24)
```

The standalone mascot widget: `cd moduller\maskot-widget; npm ci; npm run dist`.

## Contributing

Issues and pull requests are welcome. Please keep changes small, add a test that is red before your fix and green after,
and list touched files in `PATCHES.md`. New UI strings must be added to every `frontend/src/renderer/i18n/*.json`.
Upstream's contribution notes still apply: [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits & license

orkesterHAN is a **modified fork** of [Agent Orchestrator](https://github.com/Untrivial-ai/agent-orchestrator)
by Untrivial, licensed under the [Apache License 2.0](LICENSE). It is not affiliated with or endorsed by the upstream
project, Anthropic or OpenAI. Modifications are described in [PATCHES.md](PATCHES.md) and [NOTICE](NOTICE);
the original README is kept at [docs/UPSTREAM-README.md](docs/UPSTREAM-README.md).
Voice uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT); usage tables use
[ccusage](https://github.com/ryoppippi/ccusage) (MIT).
