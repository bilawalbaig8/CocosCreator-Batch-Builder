# Playable Ad Factory

A complete pipeline for building, testing, and packaging Cocos Creator playable ads at scale.

---

## The Pipeline — Overview

```
Scan Scenes → Build Test Version → Test & Validate → Build Per Scene → Mass Build → Ad Packages
```

Each phase is explained below. The **Starter Kit** that automates all of this is introduced at the end.

---

## Phase 1 — Scan Scenes

Before anything else, the pipeline needs to know which scenes exist and what their internal UUIDs are.

Each Cocos scene file has a corresponding `.scene.meta` file that contains the UUID Cocos uses to reference it internally. The scan phase reads all `.scene.meta` files in the `assets/` folder and builds a **manifest** — a structured list of every scene with its name, UUID, board type, and theme.

```json
{
  "scenes": [
    {
      "name": "hex_og_Scene_CherryBlossom_BigDiamond",
      "uuid": "b82dbd29-a14a-49ff-b089-f9d4ddc68b9c",
      "board": "bigdiamond",
      "theme": "cherryblossom",
      "target": 500
    },
    ...
  ]
}
```

**Run this whenever you add or remove scenes.** The rest of the pipeline reads from this manifest.

---

## Phase 2 — Build Test Version

Before scenes can be tested automatically, a single Cocos build must be produced that includes **all scenes at once**.

This is a standard Cocos Creator **web-mobile** build pointed at a test output folder (`build/web-test/web-mobile/`). All scenes are compiled into the same bundle so the test runner can switch between them at runtime without re-building.

**You only need to rebuild when scene content changes.** If you only change configs or iterations, skip this step.

Build settings used:
- Platform: `web-mobile`
- md5Cache: `false` (predictable filenames)
- debug: `false`
- All scenes included

---

## Phase 3 — Test & Validate

Once the test build exists, every scene is validated automatically using a headless Chromium browser (Playwright).

### How each scene is tested

1. A local HTTP server serves the test build at `http://127.0.0.1:5174/`
2. The scene is loaded via URL parameter: `?scene=hex_og_Scene_CherryBlossom_BigDiamond`
3. A scene-switcher script (injected once into `index.html`) listens for the parameter and calls `cc.director.loadScene()` after Cocos initialises
4. The test waits 5 seconds for the board to fully render
5. A drag gesture is simulated (tray → board) to trigger the first player interaction
6. A screenshot is captured

### What is validated

| Event | Meaning | How it fires |
|---|---|---|
| `DISPLAYED` | Board is fully loaded and visible | `console.log('DISPLAYED')` in `Utils.ts` |
| `CHALLENGE_STARTED` | First drag gesture was accepted | `console.log('CHALLENGE_STARTED')` in `Utils.ts` |

A scene **passes** only if both events are received. If either is missing, the scene fails.

### Live progress

As the test runs, progress is shown in real time:

```
Testing 7 scene(s)...

🔄 [1/7] hex_og_Scene_CherryBlossom_BigDiamond
  ✅ Pass  D:✓ CS:✓  (10.8s)
🔄 [2/7] hex_og_Scene_CherryBlossom_Butterfly
  ✅ Pass  D:✓ CS:✓  (11.2s)
🔄 [3/7] hex_og_Scene_DeepLavender_BigDiamond
  ❌ Fail  D:✓ CS:✗  (12.1s) — EVENT MISSING: CHALLENGE_STARTED
...
7 passed  |  0 failed  |  1m 22s total
```

### Test screenshots

A screenshot is captured for every scene at the moment of the drag gesture:

| CherryBlossom · BigDiamond | DeepLavender · Butterfly | OceanDeep · Hourglass |
|:---:|:---:|:---:|
| ![](testing/screenshots/hex_og_Scene_CherryBlossom_BigDiamond.png) | ![](testing/screenshots/hex_og_Scene_DeepLavender_Butterfly.png) | ![](testing/screenshots/hex_og_Scene_OceanDeep_Hourglass.png) |

| SunsetPeach · Shield | MidnightRose · LargeOval | OceanDeep · SmallHex |
|:---:|:---:|:---:|
| ![](testing/screenshots/hex_og_Scene_SunsetPeach_Shield.png) | ![](testing/screenshots/hex_og_Scene_MidnightRose_LargeOval.png) | ![](testing/screenshots/hex_og_Scene_OceanDeep_SmallHex.png) |

### Smart skipping

Results and a SHA-256 hash of each `.scene` file are saved after every run. On the next run:
- If the file hash matches and the last result was **pass** → scene is skipped
- If the file changed, or the last result was **fail**, or the scene is new → scene is re-tested

This means iterating on one scene is fast — only that scene re-runs.

### Test report

After each run a full HTML report is generated at `testing/report.html`, showing every scene grouped by theme with its pass/fail badge, screenshot, duration, and any error details.

> **Open directly:** double-click `starter-kit/testing/report.html` — fully self-contained, no server needed (all screenshots embedded as base64).

---

## Phase 4 — Build Per Scene

Once all scenes pass validation, a **base build** is produced for each scene individually.

A base build is a complete Cocos web-mobile build compiled for a single specific scene. Each scene gets its own build folder:

```
build/
  _base_cherryblossom_bigdiamond/web-mobile/
  _base_cherryblossom_butterfly/web-mobile/
  _base_deeplavender_bigdiamond/web-mobile/
  ...
```

**Why a separate build per scene?**
Each scene has a different board layout and visual theme. The final ad must open directly into its specific scene without a scene-selection screen. Cocos doesn't support building for a single entry scene without a separate build.

Build settings per scene:
- Platform: `web-mobile`
- md5Cache: `false`
- debug: `false`
- startScene: the specific scene being built

---

## Phase 5 — Mass Build (Ad Packages)

With a base build for each scene, the mass build phase creates every scene × iteration combination and packages it for all ad networks using **superHTML**.

### What is an iteration?

An iteration is a set of config values that controls how the ad ends. Each iteration produces a separate ad variant:

| Token | Behaviour |
|---|---|
| `12clks` | Ad ends after 12 taps |
| `30s` | Ad ends after 30 seconds |
| `60s` | Ad ends after 60 seconds |
| `120s` | Ad ends after 120 seconds |
| `500score` | No forced end — plays to target score |

### How a variant is built

For each scene × iteration pair:

1. **Copy** the scene's base build folder
2. **Inject config** — the iteration's JSON config is prepended to `src/polyfills.bundle.js`
   > Config is injected into `polyfills.bundle.js` (not `index.html`) because superHTML strips inline `<script>` tags from `index.html` during packaging.
3. **Set title** — `<title>` in `index.html` is set to the build name (superHTML uses it as the output filename)
4. **Run superHTML** — packages the ad for all 15 ad networks

### Output

Each variant is packaged for these networks:

```
AppsFlyer · Chartboost · Google (3 formats) · IronSource
Kayzen · Kwai · Meta (2 formats) · Mintegral
Moloco · Pangle (3 formats) · Smadex
TikTok · Unity · Vungle · Verve · AppLovin
```

Networks produce `.html` (single-file) or `.zip` (multi-file) depending on their format requirements.

### Build naming

Each output folder follows this naming convention:
```
{prefix}_{board}_{id}_emb_na_noseason_en_{token}_{theme}
```

Example:
```
hxs_mip_mindstorm_butterfly_42162_emb_na_noseason_en_30s_cherryblossom
```

### Scale

| Scenes | Iterations | Total ad packages |
|:---:|:---:|:---:|
| 36 | 5 | **180** |

---

---

# The Starter Kit

The **Playable Ad Factory Starter Kit** is a folder that sits inside your Cocos Creator project and automates everything described above — scan, test, build, and mass build — from a single web dashboard.

## Why Use It

| Without the Starter Kit | With the Starter Kit |
|---|---|
| Manually track which scenes changed | Smart hash-based skip — only re-tests changed scenes |
| Trigger Cocos builds manually | One-click build from the dashboard |
| Write custom scripts per project | Generic engine — works with any Cocos playable ad |
| No visibility into progress | Live streaming log + progress bar during tests and builds |
| Ad-hoc packaging steps | Fully automated superHTML packaging for all 15 networks |
| Results scattered across files | Unified dashboard with badges, report, and screenshots |

## Prerequisites

| Tool | Version | Download |
|---|---|---|
| Node.js | 18 or newer | https://nodejs.org |
| Cocos Creator | 3.8.7 | Cocos Dashboard |

Cocos Creator must be installed at:
```
C:\ProgramData\cocos\editors\Creator\3.8.7\CocosCreator.exe
```

## First-Time Setup

Open a terminal in the `starter-kit/` folder and run:

```
node setup.js
```

Expected output:
```
✅ Node.js >= 18
✅ Playwright installed
✅ Chromium installed
✅ Express installed
✅ Cocos Creator found
```

## Starting the Dashboard

**Double-click `start-dashboard.bat`**

The browser opens automatically at **http://localhost:3000**.

## Dashboard Workflow

### Step 1 — Scan
Click **"Scan Scenes"** — discovers all scenes in `assets/` and populates the manifest.

### Step 2 — Build Test Version
Click **"Build Test Version"** — triggers the Cocos CLI test build (all scenes, one bundle).

### Step 3 — Select & Test
Use the checkboxes and quick-select buttons to choose scenes, then click **"Test Selected (N)"**.

Quick-select options:
- **All** — every scene
- **None** — clear selection
- **❌ Failed** — only failing scenes
- **🔄 New & Changed** — scenes that are new or changed since last pass

Scene status badges:
- ✅ **Pass** — passed and unchanged
- 🔄 **Changed** — file changed since last pass, needs re-test
- ❌ **Fail** — last test failed
- 🆕 **New** — never tested

After testing, click **"📄 Open Test Report →"** in the dashboard, or open `starter-kit/testing/report.html` directly in any browser — no server needed.

### Step 4 — Mass Build

In the **Build** section:
1. Select scenes and iterations (all pre-checked by default)
2. Use filter pills — **All / 🆕 New / 🔄 Updated / ✅ Pass / ❌ Fail / 🏗️ Built** — to narrow the scene list
3. Set the **Starting Build ID**
4. Click **"Build"**

**What you'll see while building:**

| Phase | What the dashboard shows |
|---|---|
| Cocos CLI (base build) | Progress bar animates side-to-side + `⏳ Cocos CLI running — may take 2-10 min…` log |
| superHTML packaging | Live `⏳ Packaging... 5s / 10s / 15s…` ticks every 5 seconds |
| Each variant complete | `✓ build_name  (28s)` in green with duration |
| All done | ✅ green completion banner with total count + time |

After the build finishes:
- A ✅ **Build Complete** banner shows the package count and total time
- Click **📄 Open Build Report →** to open a self-contained HTML report in a new tab — no server needed
- The report contains: total packages / scenes / iterations / total time summary, per-scene Cocos build times, per-iteration packaging averages, and the full numbered list of every package built with its duration

## Folder Structure

```
starter-kit/
  start-dashboard.bat       ← double-click to launch
  setup.js                  ← first-time install
  README.md                 ← this file
  CLAUDE.md                 ← Claude onboarding guide

  mass-build/
    manifest.json           ← all scenes (UUID, board, theme)
    iterations.json         ← all iterations + config values
    settings.json           ← Cocos path + naming pattern + starting build ID
    build-all.js            ← mass build engine (generic, never edit)

  testing/
    build-test.js           ← Cocos CLI test build (all scenes)
    run-tests.js            ← Playwright scene validator (generic, never edit)
    build-settings.json     ← fixed Cocos settings for test build
    results.json            ← auto-updated per-scene hash + pass/fail status
    screenshots/            ← one PNG per scene (captured at test time)
    report.html             ← generated HTML test report

  dashboard/
    server.js               ← Express backend (API routes + static server)
    index.html              ← dashboard UI

  assets/Scripts/
    PlayableConfig.ts       ← config contract (copy to game scripts)
```

## Config Files Reference

| File | What it controls |
|---|---|
| `mass-build/manifest.json` | All scenes — name, UUID, board, theme, target score |
| `mass-build/iterations.json` | All iterations and their injected config values |
| `mass-build/settings.json` | Cocos path, naming pattern, starting build ID |
| `testing/results.json` | Auto-updated test results — do not edit manually |

## Common Claude Commands

| Say this | Claude does |
|---|---|
| "Add a 45s iteration" | Adds entry to `iterations.json` |
| "Remove the 12-click iteration" | Removes it from `iterations.json` |
| "Change the naming convention" | Updates `namingPattern` in `settings.json` |
| "Test all scenes" | `node starter-kit/testing/run-tests.js --all` |
| "Build everything" | `node starter-kit/mass-build/build-all.js` |
| "Build only butterfly scenes" | `node starter-kit/mass-build/build-all.js --scenes scn1,scn2` |

## Troubleshooting

**"Node.js is not installed"**
Download and install Node.js 18+ from https://nodejs.org, then run `start-dashboard.bat` again.

**"Cocos Creator not found"**
Open Cocos Dashboard and install Creator 3.8.7. Default path:
`C:\ProgramData\cocos\editors\Creator\3.8.7\CocosCreator.exe`

**Test build takes forever**
Cocos builds can take 5–15 minutes. The dashboard shows an animated progress bar during the silent period — this is normal. If there's no response for more than 20 minutes, close and retry.

**Build log goes silent for several minutes**
This is expected during the Cocos CLI base build phase — `spawnSync` blocks all output until the build completes. The dashboard shows `⏳ Cocos CLI running — may take 2-10 min…` and an animated (indeterminate) progress bar so you can see it's still working. The log resumes automatically once the base build finishes and superHTML packaging starts.

**No "📄 Open Build Report" link appears**
The report link only appears after a successful build completes. If the build failed, check the error banner and build log for details.

**Scene shows ❌ Fail**
Open `starter-kit/testing/report.html` directly in your browser — it shows the error and screenshot for each failing scene. Fix in Cocos Creator, rebuild the test version, then re-test.

**Build output is missing files**
Check that `extensions/super-html/dist/core/build.js` exists in the project root. The superHTML extension must be installed in Cocos Creator.
