#!/usr/bin/env node
/**
 * server.js — local Express dashboard server for the Playable Ad Factory.
 *
 * Run: node starter-kit/dashboard/server.js
 * Opens: http://localhost:3000
 *
 * Routes:
 *   GET  /api/config      manifest + iterations + settings (for populating UI)
 *   GET  /api/status      scenes list with current status badges from results.json
 *   POST /api/test        { scenes: [...] } → streams ndjson progress events in real time
 *   POST /api/build-test  → runs build-test.js (blocking, returns when done)
 *   POST /api/build       { scenes, iterations, startId } → build-all.js (blocking)
 *   GET  /report.html     serves testing/report.html
 *   GET  /screenshots/*   serves testing/screenshots/
 */

'use strict';

const express = require(require('path').join(__dirname, 'node_modules', 'express'));
const fs      = require('fs');
const path    = require('path');
const { spawn } = require('child_process');
const crypto    = require('crypto');

const DASHBOARD_DIR = __dirname;
const STARTER_KIT   = path.resolve(DASHBOARD_DIR, '..');
const PROJECT_ROOT  = path.resolve(STARTER_KIT, '..');

const app = express();
app.use(express.json());
app.use(express.static(DASHBOARD_DIR));

// ── Config file paths ─────────────────────────────────────────────────────────
const manifestPath   = path.join(STARTER_KIT, 'mass-build', 'manifest.json');
const iterationsPath = path.join(STARTER_KIT, 'mass-build', 'iterations.json');
const settingsPath   = path.join(STARTER_KIT, 'mass-build', 'settings.json');
const resultsPath    = path.join(STARTER_KIT, 'testing', 'results.json');

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function findSceneFile(sceneName) {
  const candidates = [
    path.join(PROJECT_ROOT, 'assets', `${sceneName}.scene`),
    path.join(PROJECT_ROOT, 'assets', 'scene', `${sceneName}.scene`),
    path.join(PROJECT_ROOT, 'assets', 'scenes', `${sceneName}.scene`),
  ];
  return candidates.find(p => fs.existsSync(p)) ?? null;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

// ── Scene scanning helpers ────────────────────────────────────────────────────

function findMetaFiles(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findMetaFiles(full, results);
    else if (entry.name.endsWith('.scene.meta')) results.push(full);
  }
  return results;
}

function parseSceneName(name) {
  // hex_og_Scene_CherryBlossom_BigDiamond → theme=cherryblossom, board=bigdiamond
  // hex_og_Scene_MidnightRose             → theme=midnightrose,  board=midnightrose
  const match = name.match(/_[Ss]cene_(.+)$/);
  if (match) {
    const parts = match[1].split('_');
    const board = parts[parts.length - 1].toLowerCase();
    const theme = parts.slice(0, -1).join('').toLowerCase() || board;
    return { board, theme };
  }
  const parts = name.split('_');
  const board = parts[parts.length - 1].toLowerCase();
  return { board, theme: board };
}

// ── Routes ────────────────────────────────────────────────────────────────────

// Streaming smoke-test — confirms Express ndjson streaming works
app.get('/api/ping-stream', (req, res) => {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();
  if (req.socket) req.socket.setNoDelay(true);
  let i = 0;
  const t = setInterval(() => {
    res.write(JSON.stringify({ tick: ++i }) + '\n');
    if (i >= 3) { clearInterval(t); res.end(); }
  }, 200);
});

// Scan assets/ for .scene.meta files and rebuild manifest.json
app.post('/api/scan', (req, res) => {
  try {
    const assetsDir = path.join(PROJECT_ROOT, 'assets');
    const metaFiles = findMetaFiles(assetsDir);

    const existing = readJson(manifestPath);
    const existingMap = {};
    if (existing?.scenes) {
      for (const s of existing.scenes) existingMap[s.name] = s;
    }

    const scenes = [];
    for (const metaPath of metaFiles) {
      const meta = readJson(metaPath);
      if (!meta?.uuid) continue;
      const name = path.basename(metaPath, '.scene.meta');
      const { board, theme } = parseSceneName(name);
      scenes.push({
        name,
        uuid: meta.uuid,
        board,
        theme,
        target: existingMap[name]?.target ?? 500,
      });
    }

    scenes.sort((a, b) => a.name.localeCompare(b.name));
    fs.writeFileSync(manifestPath, JSON.stringify({ scenes }, null, 2), 'utf8');

    const newCount = scenes.filter(s => !existingMap[s.name]).length;
    res.json({ success: true, total: scenes.length, newCount, scenes });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// Populate the UI: manifest + iterations + settings
app.get('/api/config', (req, res) => {
  res.json({
    manifest:   readJson(manifestPath),
    iterations: readJson(iterationsPath),
    settings:   readJson(settingsPath),
  });
});

// Scene list with live status badges
app.get('/api/status', (req, res) => {
  const manifest = readJson(manifestPath);
  const results  = readJson(resultsPath) ?? {};
  if (!manifest) { res.status(500).json({ error: 'manifest.json not found' }); return; }

  const scenes = manifest.scenes.map(s => {
    const r        = results[s.name];
    const sceneFile = findSceneFile(s.name);
    const hash     = sceneFile ? sha256File(sceneFile) : null;
    let badge;
    if (!r)                           badge = 'new';
    else if (r.status === 'fail')     badge = 'fail';
    else if (hash && r.hash !== hash) badge = 'changed';
    else                              badge = 'pass';
    const baseBuildPath = path.join(PROJECT_ROOT, 'build', `_base_${s.theme}_${s.board}`, 'web-mobile');
    const baseBuilt     = fs.existsSync(baseBuildPath);
    return { ...s, badge, lastTested: r?.lastTested ?? null, durationMs: r?.durationMs ?? null, baseBuilt };
  });

  const testBuildPath = path.join(PROJECT_ROOT, 'build', 'web-test', 'web-mobile', 'index.html');
  const hasBuild = fs.existsSync(testBuildPath);

  res.json({ scenes, hasBuild });
});

// ── Streaming test runner ─────────────────────────────────────────────────────
//
// POST /api/test  { scenes: ['name1', 'name2', ...] }
//
// Response: application/x-ndjson — one JSON object per line, flushed in real time.
//
// Line types (parsed from run-tests.js stderr PROGRESS: events):
//   { type: 'start',  total: N }
//   { type: 'scene',  current: N, total: N, name: '...', pct: N }
//   { type: 'result', current: N, total: N, name: '...', pct: N, status: 'pass'|'fail', durationMs: N }
//   { type: 'done',   passed: N, failed: N, totalDurationMs: N }
//   { type: 'log',    text: '...' }   ← human-readable stdout lines
//   { type: 'error',  message: '...' }

app.post('/api/test', (req, res) => {
  const { scenes, force } = req.body ?? {};
  const args = [];
  if (force) args.push('--all');
  if (Array.isArray(scenes) && scenes.length > 0) args.push(`--scenes=${scenes.join(',')}`);

  // Streaming headers — send immediately so browser can start reading
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no'); // disable nginx buffering if behind a proxy
  res.flushHeaders?.();

  // Disable Nagle's algorithm so each res.write() is sent immediately
  // without waiting to batch with other small packets
  if (req.socket) req.socket.setNoDelay(true);

  // Send an immediate ping so the browser knows the stream is alive
  res.write(JSON.stringify({ type: 'log', text: '⚙️ Server received test request, spawning runner…' }) + '\n');

  const scriptPath = path.join(STARTER_KIT, 'testing', 'run-tests.js');
  console.log(`[test] spawning: node ${scriptPath}`);
  console.log(`[test] cwd: ${PROJECT_ROOT}`);
  console.log(`[test] args: ${JSON.stringify(args)}`);
  console.log(`[test] script exists: ${fs.existsSync(scriptPath)}`);

  const proc = spawn('node', [scriptPath, ...args], {
    cwd: PROJECT_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  console.log(`[test] spawned PID: ${proc.pid}`);

  // Kill the child only if the browser tab is actually closed/navigated away
  // (res 'close' fires on response disconnect; req 'close' fires as soon as
  //  the POST body is fully received — which would kill the process immediately)
  res.on('close', () => {
    console.log(`[test] res closed — killing PID ${proc.pid}`);
    if (!proc.killed) proc.kill();
  });

  function safeSend(obj) {
    try {
      const ok = res.write(JSON.stringify(obj) + '\n');
      // If write returns false the buffer is full — wait for drain before continuing
      // (rare on localhost, but prevents data loss under load)
      if (!ok) res.once('drain', () => {});
    } catch {}
  }

  // stdout → human-readable log lines forwarded to the browser's live log
  proc.stdout.on('data', chunk => {
    const lines = chunk.toString().split('\n');
    for (const line of lines) {
      const t = line.trim();
      if (t) safeSend({ type: 'log', text: t });
    }
  });

  // stderr → PROGRESS: structured events (parsed); non-PROGRESS lines sent as log too
  let stderrBuf = '';
  proc.stderr.on('data', chunk => {
    stderrBuf += chunk.toString();
    // Process complete lines only (last fragment stays in buffer)
    const lines = stderrBuf.split('\n');
    stderrBuf = lines.pop(); // keep the trailing incomplete line
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('PROGRESS:')) {
        try {
          const payload = JSON.parse(t.slice('PROGRESS:'.length));
          safeSend(payload);
        } catch {}
      } else {
        // Forward other stderr lines (errors, warnings) as log entries so they're visible
        safeSend({ type: 'log', text: t });
      }
    }
  });

  proc.on('close', (code) => {
    // Flush any remaining buffer fragment
    const remaining = stderrBuf.trim();
    if (remaining.startsWith('PROGRESS:')) {
      try {
        const payload = JSON.parse(remaining.slice('PROGRESS:'.length));
        safeSend(payload);
      } catch {}
    } else if (remaining) {
      safeSend({ type: 'log', text: remaining });
    }
    if (code !== 0 && code !== null) {
      safeSend({ type: 'log', text: `⚠️ Test process exited with code ${code}` });
    }
    try { res.end(); } catch {}
  });

  proc.on('error', err => {
    safeSend({ type: 'error', message: err.message });
    try { res.end(); } catch {}
  });
});

// ── Blocking script runner (build commands) ───────────────────────────────────

function runScript(scriptPath, args, res) {
  const proc = spawn('node', [scriptPath, ...args], {
    cwd: PROJECT_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  proc.stdout.on('data', d => { output += d; });
  proc.stderr.on('data', d => { output += d; });

  proc.on('close', code => {
    res.json({ success: code === 0, output, code });
  });

  proc.on('error', err => {
    res.json({ success: false, output: err.message, code: -1 });
  });
}

// Trigger Cocos test build (optionally filtered to specific scene names)
app.post('/api/build-test', (req, res) => {
  const { scenes } = req.body ?? {};
  const args = [];
  if (Array.isArray(scenes) && scenes.length > 0) args.push(`--scenes=${scenes.join(',')}`);
  runScript(path.join(STARTER_KIT, 'testing', 'build-test.js'), args, res);
});

// Mass build (streaming — emits ndjson PROGRESS events from build-all.js stderr)
app.post('/api/build', (req, res) => {
  const { scenes, iterations, startId } = req.body ?? {};
  const args = [];
  if (Array.isArray(scenes)     && scenes.length > 0)     args.push(`--scenes=${scenes.join(',')}`);
  if (Array.isArray(iterations) && iterations.length > 0) args.push(`--iterations=${iterations.join(',')}`);
  if (startId != null)                                     args.push(`--startId=${startId}`);

  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  if (req.socket) req.socket.setNoDelay(true);

  res.write(JSON.stringify({ type: 'log', text: '⚙️ Starting mass build…' }) + '\n');

  const scriptPath = path.join(STARTER_KIT, 'mass-build', 'build-all.js');
  const proc = spawn('node', [scriptPath, ...args], {
    cwd: PROJECT_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  res.on('close', () => { if (!proc.killed) proc.kill(); });

  function safeSend(obj) {
    try { res.write(JSON.stringify(obj) + '\n'); } catch {}
  }

  proc.stdout.on('data', chunk => {
    chunk.toString().split('\n').forEach(line => {
      const t = line.trim();
      if (t) safeSend({ type: 'log', text: t });
    });
  });

  let stderrBuf = '';
  proc.stderr.on('data', chunk => {
    stderrBuf += chunk.toString();
    const lines = stderrBuf.split('\n');
    stderrBuf = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('PROGRESS:')) {
        try { safeSend(JSON.parse(t.slice('PROGRESS:'.length))); } catch {}
      } else {
        safeSend({ type: 'log', text: t });
      }
    }
  });

  proc.on('close', code => {
    const remaining = stderrBuf.trim();
    if (remaining.startsWith('PROGRESS:')) {
      try { safeSend(JSON.parse(remaining.slice('PROGRESS:'.length))); } catch {}
    } else if (remaining) {
      safeSend({ type: 'log', text: remaining });
    }
    if (code !== 0 && code !== null) {
      safeSend({ type: 'error', message: `Build process exited with code ${code}` });
    }
    try { res.end(); } catch {}
  });

  proc.on('error', err => {
    safeSend({ type: 'error', message: err.message });
    try { res.end(); } catch {}
  });
});

// Serve Playwright HTML report
app.get('/report.html', (req, res) => {
  const reportPath = path.join(STARTER_KIT, 'testing', 'report.html');
  if (!fs.existsSync(reportPath)) {
    res.status(404).send('<h1>Report not generated yet.</h1><p>Run tests first.</p>');
    return;
  }
  res.sendFile(reportPath);
});

// Serve test screenshots
app.use('/screenshots', express.static(path.join(STARTER_KIT, 'testing', 'screenshots')));

// ── Start ─────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n📊 Playable Ad Factory Dashboard`);
  console.log(`   http://localhost:${PORT}\n`);
});
