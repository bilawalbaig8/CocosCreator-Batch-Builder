# Playable Ad Factory — Claude Onboarding Guide

When a user says "read this project and set it up", run these steps in order.
This file lives in `starter-kit/CLAUDE.md` inside the Cocos Creator project root.

---

## Step 1 — Read config files

Read all files in `starter-kit/mass-build/` and `starter-kit/testing/`.
Understand the current state of manifest.json, iterations.json, settings.json.

## Step 2 — Scan scenes

Find all `.scene.meta` files in `assets/`. For each file:
- Extract the `uuid` value from the meta file
- Derive board and theme from the scene file name (ask user for the naming convention if unclear)
- Ask user for the `target` score for each scene if not obvious

Fill `starter-kit/mass-build/manifest.json` with the discovered scenes.
Example entry:
```json
{
  "name": "hex_og_Scene_CherryBlossom_Butterfly",
  "uuid": "b82dbd29-a14a-49ff-b089-f9d4ddc68b9c",
  "board": "butterfly",
  "theme": "cherryblossom",
  "target": 500
}
```

## Step 3 — Detect Cocos CLI and fill settings.json

Check for Cocos Creator at these paths:
- **Windows:** `C:\ProgramData\cocos\editors\Creator\3.8.7\CocosCreator.exe`
- **Mac:** `/Applications/CocosCreator/Creator/3.8.7/CocosCreator.app/Contents/MacOS/CocosCreator`

Ask the user for:
- `namingPrefix` — e.g. `hxs_mip_mindstorm`
- `startingBuildId` — the build ID to start from

Fill `starter-kit/mass-build/settings.json` with all values.

## Step 4 — Adapt PlayableConfig.ts

Read the main gameplay script (look for the file that reads `window.__PLAYABLE_CONFIG`).
Find all properties it reads from the config object.
Update `assets/Scripts/PlayableConfig.ts` so the `PlayableConfig` interface matches those exact property names.
Copy the file to `assets/Scripts/` if it isn't there yet.

## Step 5 — Run setup

```
node starter-kit/setup.js
```

Review the ✅/❌ checklist and fix any failures before continuing.

## Step 6 — Create project memory

Create `.claude/memory/` files using the project's memory conventions.
Save: scene list, board/theme mapping, build settings, naming convention, Cocos CLI path.

## Step 7 — Report to user

Tell the user:
- How many scenes were found and added to manifest.json
- What values still need their input (if any)
- How to start the dashboard: `node starter-kit/dashboard/server.js`
- How to run the first test build: click "Build Test Version" in the dashboard

---

## Contract — Every game must implement

| Rule | Requirement |
|---|---|
| Config reading | At `start()`, read `window.__PLAYABLE_CONFIG` and apply values to game properties |
| DISPLAYED event | `console.log('DISPLAYED')` fires when the game board/level is fully loaded |
| CHALLENGE_STARTED event | `console.log('CHALLENGE_STARTED')` fires on first player interaction |
| Build platform | Cocos Creator 3.8.7, web-mobile, no md5Cache, debug false |

**Why polyfills.bundle.js:** superHTML strips inline `<script>` tags from `index.html`.
Config must be prepended to `src/polyfills.bundle.js` to survive packaging.
`build-all.js` handles this automatically.

---

## Key files reference

| File | Purpose | Who edits |
|---|---|---|
| `starter-kit/mass-build/manifest.json` | Scene list with UUIDs | Claude (onboarding) |
| `starter-kit/mass-build/iterations.json` | Build iterations + configs | Claude (when user asks) |
| `starter-kit/mass-build/settings.json` | Cocos path + naming pattern | Claude (onboarding) |
| `starter-kit/mass-build/build-all.js` | Build engine — never game-specific | Never edit |
| `starter-kit/testing/run-tests.js` | Playwright scene validator | Never edit |
| `starter-kit/testing/results.json` | Per-scene test results + hashes | Auto-updated by tests |
| `starter-kit/dashboard/server.js` | Local dashboard server | Never edit |
| `assets/Scripts/PlayableConfig.ts` | Config contract | Claude (adapts per game) |

---

## Common Claude tasks

| User says | Claude does |
|---|---|
| "Add a 45s iteration" | Edit `iterations.json` — add `{ "token": "45s", "config": { "enableGameEndTimer": true, "gameEndTimerSeconds": 45, ... } }` |
| "Remove the 12-click iteration" | Edit `iterations.json` — remove that entry |
| "Change naming convention" | Edit `namingPattern` in `settings.json` |
| "Test all scenes" | `node starter-kit/testing/run-tests.js --all` |
| "Build everything" | `node starter-kit/mass-build/build-all.js` |
| "Build only butterfly scenes" | `node starter-kit/mass-build/build-all.js --scenes scene1,scene2` |

---

## Cocos CLI gotchas (applies to all projects)

| Issue | Fix |
|---|---|
| CLI exits code 36 even on success | Check output folder exists, not exit code |
| `outputName` puts output inside saved `buildPath` parent | Use `buildPath=project://build/<name>` instead |
| superHTML strips inline `<script>` from `index.html` | Inject config into `src/polyfills.bundle.js` |
| superHTML filename = `<title>` minus "Cocos Creator \| " | Set `<title>` to build name before running superHTML |
| kwai logs "thumbnail_cover.jpg no find" | Expected warning — does not fail the build |
| `spawnSync` (Cocos CLI) blocks Node.js event loop | No logs possible during build — dashboard shows indeterminate progress bar; `build-all.js` logs `⏳ Cocos CLI running…` before the silence |
| superHTML packaging has no built-in progress output | `build-all.js` runs a `setInterval` heartbeat every 5s during `await runSuperHtml()` emitting `⏳ Packaging... Xs` |

## Build output & reporting

After a successful mass build the dashboard shows:
- **Completion banner** — ✅ green with total package count and duration
- **📄 Open Build Report** — standalone HTML file (no server needed) containing:
  - Summary: total packages / scenes / iterations / total time
  - Per-scene Cocos CLI build times
  - Per-iteration packaging avg + total
  - Full numbered package list with build names and durations

The report is generated client-side from `buildTimingData` accumulated during the streaming build run. It opens via `URL.createObjectURL()` — the link is session-only (lost on page refresh).
