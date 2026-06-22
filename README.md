# CocosCreator Batch Builder — Playable Ad Factory

A production-ready starter kit for mass-building Cocos Creator 3.8.7 playable ads. Drop it into any Cocos Creator project to get **automated multi-scene builds**, **iteration variants**, **superHTML packaging**, **Playwright scene validation**, and a **local web dashboard** — all in one toolchain.

---

## What It Does

A typical playable ad campaign requires building the same game scene across multiple **ad-network variants** (30-second timer, 60-second timer, 12-click cap, score-based end, etc.) and packaging each one as a self-contained HTML file. Doing this by hand is slow and error-prone.

This kit automates the full pipeline:

```
Scene UUIDs (manifest.json)
        │
        ▼
Cocos Creator CLI  ──►  web-mobile build per scene
        │
        ▼
Config injection   ──►  window.__PLAYABLE_CONFIG injected into polyfills.bundle.js
        │
        ▼
superHTML packaging ──►  self-contained .html per (scene × iteration)
        │
        ▼
Playwright tests   ──►  DISPLAYED + CHALLENGE_STARTED events validated per scene
        │
        ▼
Dashboard report   ──►  per-package timings, build list, pass/fail badges
```

---

## Project Structure

```
starter-kit/
├── setup.js                    # One-time dependency installer
├── mass-build/
│   ├── build-all.js            # Mass build engine — never edit for game-specific config
│   ├── manifest.json           # Scene list: name, UUID, board, theme, target score
│   ├── iterations.json         # Build variants: token + config overrides
│   ├── settings.json           # Cocos CLI path, naming pattern, build ID counter
│   └── test-build-all.js       # Unit tests for pure build functions
├── testing/
│   ├── run-tests.js            # Playwright scene validator
│   ├── build-test.js           # Builds a debug-friendly "web-test" target
│   ├── build-settings.json     # Test-build specific settings
│   └── results.json            # Per-scene test results + scene hash (auto-updated)
├── dashboard/
│   └── server.js               # Express server — local build/test dashboard
└── assets/Scripts/
    └── PlayableConfig.ts       # TypeScript config contract (adapt per game)
```

---

## Requirements

| Dependency | Minimum version |
|---|---|
| Node.js | 18+ |
| Cocos Creator | 3.8.7 |
| superHTML | Installed at path set in `settings.json` |

---

## First-Time Setup

**1. Place the starter kit inside your Cocos Creator project root:**

```
MyGame/                       ← Cocos Creator project root
├── assets/
├── starter-kit/              ← this repo goes here
└── project.json
```

**2. Run the setup script:**

```bash
node starter-kit/setup.js
```

This will:
- Verify Node.js ≥ 18
- Install Playwright (used for scene testing)
- Install Chromium browser for Playwright
- Install Express (used by the dashboard)
- Validate your Cocos CLI path

**3. Configure `mass-build/settings.json`:**

```json
{
  "cocosExe": "C:\\ProgramData\\cocos\\editors\\Creator\\3.8.7\\CocosCreator.exe",
  "superHtmlBuild": "path/to/superhtml/Build.js",
  "cocosVersion": "3.8.7",
  "namingPrefix": "hxs_mip_mindstorm",
  "namingPattern": "{prefix}_{board}_{id}_emb_na_noseason_en_{token}_{theme}",
  "startingBuildId": 42100
}
```

> **macOS path:** `/Applications/CocosCreator/Creator/3.8.7/CocosCreator.app/Contents/MacOS/CocosCreator`

**4. Populate `mass-build/manifest.json` with your scenes:**

```json
{
  "scenes": [
    {
      "name": "hex_og_Scene_CherryBlossom_Butterfly",
      "uuid": "b82dbd29-a14a-49ff-b089-f9d4ddc68b9c",
      "board": "butterfly",
      "theme": "cherryblossom",
      "target": 500
    }
  ]
}
```

The dashboard can auto-scan your `assets/` folder for `.scene.meta` files and populate this file for you (see **Dashboard → Scan Scenes**).

---

## Starting the Dashboard

```bash
node starter-kit/dashboard/server.js
```

Opens at **http://localhost:3000**

The dashboard gives you a visual UI for everything in this kit:

| Panel | What it does |
|---|---|
| **Scene Status** | Badge per scene: `new` / `pass` / `fail` / `changed` (changed = scene file modified since last test) |
| **Scan Scenes** | Auto-discovers `.scene.meta` files in `assets/` and rebuilds `manifest.json` |
| **Build Test Version** | Triggers a debug Cocos build for quick Playwright validation |
| **Run Tests** | Runs Playwright against selected scenes — streams real-time pass/fail results |
| **Mass Build** | Runs the full build pipeline — streams live progress per variant |
| **Build Report** | Standalone HTML file with per-package timings, generated after every mass build |
| **Screenshots** | Per-scene screenshots captured by Playwright during testing |

---

## Build Iterations

Iterations are defined in `mass-build/iterations.json`. Each iteration produces one output package per scene.

```json
{
  "iterations": [
    {
      "token": "12clks",
      "config": {
        "enableGameEndClickCount": true,
        "gameEndClickCount": 12,
        "enableGameEndTimer": false
      }
    },
    {
      "token": "30s",
      "config": {
        "enableGameEndTimer": true,
        "gameEndTimerSeconds": 30,
        "enableGameEndClickCount": false
      }
    },
    {
      "token": "{target}score",
      "config": {
        "enableGameEndClickCount": false,
        "enableGameEndTimer": false
      }
    }
  ]
}
```

The `{target}` token in an iteration's `token` field is replaced per-scene by the scene's `target` value from `manifest.json`. So a scene with `"target": 500` produces a package named `...500score...`.

Default iterations included:

| Token | Description |
|---|---|
| `12clks` | Game ends after 12 taps |
| `30s` | Game ends after 30 seconds |
| `60s` | Game ends after 60 seconds |
| `120s` | Game ends after 120 seconds |
| `{target}score` | Game ends when player reaches scene's target score |

To add or remove iterations, edit `iterations.json`. The dashboard lets you cherry-pick which iterations to build via checkboxes.

---

## Running Builds from the CLI

**Build all scenes, all iterations:**
```bash
node starter-kit/mass-build/build-all.js
```

**Build specific scenes:**
```bash
node starter-kit/mass-build/build-all.js --scenes hex_og_Scene_CherryBlossom_Butterfly,hex_og_Scene_MidnightRose
```

**Build specific iterations only:**
```bash
node starter-kit/mass-build/build-all.js --iterations 30s,60s
```

**Override the starting build ID:**
```bash
node starter-kit/mass-build/build-all.js --startId 43000
```

**Run Playwright tests for all scenes:**
```bash
node starter-kit/testing/run-tests.js --all
```

**Run unit tests for build functions:**
```bash
node starter-kit/mass-build/test-build-all.js
```

---

## Output Structure

Each mass build produces one folder per package inside `build/`:

```
build/
├── _base_cherryblossom_butterfly/     ← reusable Cocos web-mobile build (intermediate)
│   └── web-mobile/
├── hxs_mip_mindstorm_butterfly_42100_emb_na_noseason_en_30s_cherryblossom/
├── hxs_mip_mindstorm_butterfly_42101_emb_na_noseason_en_60s_cherryblossom/
├── hxs_mip_mindstorm_butterfly_42102_emb_na_noseason_en_12clks_cherryblossom/
└── ...
```

Package naming follows the pattern set in `settings.json`:
```
{prefix}_{board}_{id}_emb_na_noseason_en_{token}_{theme}
```

---

## Config Injection

Each iteration injects its config values as `window.__PLAYABLE_CONFIG` into the build at packaging time. The config is prepended to `src/polyfills.bundle.js` (not injected as an inline `<script>`) because superHTML strips inline scripts from `index.html`.

Your game must read this at `start()`:

```typescript
import { readPlayableConfig } from './PlayableConfig';

start() {
  const cfg = readPlayableConfig();
  if (cfg.enableGameEndTimer) {
    this.timerSeconds = cfg.gameEndTimerSeconds;
  }
}
```

---

## Game Contract

Every game integrated with this kit must implement three requirements:

| Requirement | Implementation |
|---|---|
| **Config reading** | At `start()`, read `window.__PLAYABLE_CONFIG` and apply values to game properties |
| **DISPLAYED event** | `console.log('DISPLAYED')` when the board/level is fully loaded and visible |
| **CHALLENGE_STARTED event** | `console.log('CHALLENGE_STARTED')` on first player interaction |

These are validated automatically by Playwright during testing.

The `PlayableConfig.ts` file defines the TypeScript interface for the config object. When onboarding a new game, adapt this interface to match the property names the game's gameplay script actually reads.

---

## PlayableConfig Interface

```typescript
export interface PlayableConfig {
  enableGameEndClickCount: boolean;
  gameEndClickCount: number;
  enableGameEndTimer: boolean;
  gameEndTimerSeconds: number;
  enableStoreClickCount: boolean;
  storeClickCount: number;
  enableStoreTimer: boolean;
  storeTimerSeconds: number;
}
```

This is the default interface for the HexaMerge game. For a different game, update the property names to match what that game's script reads from `window.__PLAYABLE_CONFIG`.

---

## Known Cocos CLI Behaviour

| Issue | Explanation |
|---|---|
| CLI exits with code 36 on success | This is normal. The build checks whether the output folder exists, not the exit code. |
| No output during Cocos build | `spawnSync` blocks the event loop. The CLI runs silently for 2–10 minutes. The dashboard shows an indeterminate progress bar during this phase. |
| superHTML produces no progress output | A heartbeat log is emitted every 5 seconds (`⏳ Packaging... Xs`) to confirm it is still running. |
| superHTML filename derived from `<title>` | The title is set to the build name before superHTML runs; it strips the "Cocos Creator | " prefix automatically. |
| `thumbnail_cover.jpg no find` warning from kwai | Expected — does not fail the build. |

---

## Dashboard API Reference

The dashboard exposes a REST API used internally by the frontend. All streaming endpoints use `application/x-ndjson`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/config` | Returns `manifest.json`, `iterations.json`, `settings.json` |
| `GET` | `/api/status` | Scene list with live `new/pass/fail/changed` badges |
| `POST` | `/api/scan` | Scans `assets/` for `.scene.meta` files, rebuilds `manifest.json` |
| `POST` | `/api/test` | Streams Playwright test progress (ndjson) |
| `POST` | `/api/build-test` | Triggers a Cocos test build |
| `POST` | `/api/build` | Streams mass build progress (ndjson) |
| `GET` | `/report.html` | Serves the Playwright HTML report |
| `GET` | `/screenshots/*` | Serves per-scene test screenshots |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Game engine | Cocos Creator 3.8.7 |
| Build engine | Node.js + Cocos Creator CLI |
| HTML packaging | superHTML |
| Testing | Playwright (Chromium) |
| Dashboard server | Express 4 |
| Dashboard frontend | Vanilla HTML/CSS/JS (no bundler) |
| Config language | TypeScript (PlayableConfig.ts) |

---

## License

MIT
