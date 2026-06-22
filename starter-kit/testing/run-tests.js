#!/usr/bin/env node
/**
 * run-tests.js — smart Playwright scene validator.
 *
 * Scene-loading approach is taken directly from the working proof-of-concept
 * (testing/run-tests.js). On top of that it adds:
 *   - Manifest-driven scene list (reads starter-kit/mass-build/manifest.json)
 *   - Hash-based smart skipping (only re-tests changed / failed / new scenes)
 *   - Per-scene timing and results stored in testing/results.json
 *   - PROGRESS: events on stderr so the dashboard can stream live progress
 *
 * Usage:
 *   node starter-kit/testing/run-tests.js               # test changed + new scenes
 *   node starter-kit/testing/run-tests.js --all         # force-test every scene
 *   node starter-kit/testing/run-tests.js --scenes=a,b  # test specific scenes by name
 */

'use strict';

const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');
const http   = require('http');

const TESTING_DIR  = __dirname;
const STARTER_KIT  = path.resolve(TESTING_DIR, '..');
const PROJECT_ROOT = path.resolve(STARTER_KIT, '..');

const BUILD_DIR = path.join(PROJECT_ROOT, 'build', 'web-test', 'web-mobile');
const PORT      = parseInt(process.env.TEST_PORT || '5174', 10);
const VIEWPORT  = { width: 390, height: 844 };   // iPhone 14 Pro

// ── Progress helper (dashboard streaming) ────────────────────────────────────

function progress(obj) {
  process.stderr.write('PROGRESS:' + JSON.stringify(obj) + '\n');
}

// ── Formatting helpers ────────────────────────────────────────────────────────

function fmtMs(ms) {
  if (ms == null) return '—';
  if (ms < 1000)  return ms + 'ms';
  return (ms / 1000).toFixed(1) + 's';
}

function fmtMsTotal(ms) {
  if (ms == null) return '—';
  const mins = Math.floor(ms / 60000);
  const secs = Math.round((ms % 60000) / 1000);
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

// ── Local HTTP server (taken from POC — file:// breaks Cocos asset loading) ──

function startServer() {
  const MIME = {
    '.html': 'text/html',  '.js':   'application/javascript',
    '.json': 'application/json',    '.css':  'text/css',
    '.png':  'image/png',           '.jpg':  'image/jpeg',
    '.mp3':  'audio/mpeg',          '.wasm': 'application/wasm',
  };

  const server = http.createServer((req, res) => {
    let filePath = path.join(BUILD_DIR, req.url.split('?')[0]);
    if (filePath.endsWith('/') || !path.extname(filePath)) {
      filePath = path.join(BUILD_DIR, 'index.html');
    }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      const mime = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      res.end(data);
    });
  });

  return new Promise((resolve, reject) => {
    server.listen(PORT, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

// ── Scene switcher injection (taken from POC — idempotent) ───────────────────

function injectSceneSwitcher() {
  const indexPath = path.join(BUILD_DIR, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  if (html.includes('__SCENE_SWITCHER__')) return; // already done

  const snippet = `
<!-- __SCENE_SWITCHER__ injected by run-tests.js -->
<script>
(function() {
  var param = new URLSearchParams(window.location.search).get('scene');
  if (!param) return;
  var attempts = 0;
  var interval = setInterval(function() {
    attempts++;
    try {
      if (window.cc && cc.director && cc.director.getScene()) {
        clearInterval(interval);
        if (cc.director.getScene().name !== param) {
          cc.director.loadScene(param, function(err) {
            if (err) console.error('[SceneSwitcher] Failed: ' + param, err);
          });
        }
      }
    } catch(e) {}
    if (attempts > 200) { clearInterval(interval); }
  }, 100);
})();
</script>`;

  html = html.replace('</body>', snippet + '\n</body>');
  fs.writeFileSync(indexPath, html, 'utf8');
  console.log('  Scene switcher injected into index.html');
}

// ── Hash helper ───────────────────────────────────────────────────────────────

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function findSceneFile(sceneName) {
  const candidates = [
    path.join(PROJECT_ROOT, 'assets', `${sceneName}.scene`),
    path.join(PROJECT_ROOT, 'assets', 'scene', `${sceneName}.scene`),
    path.join(PROJECT_ROOT, 'assets', 'scenes', `${sceneName}.scene`),
  ];
  return candidates.find(p => fs.existsSync(p)) ?? null;
}

// ── Report generator ──────────────────────────────────────────────────────────

function writeHtmlReport(outputPath, scenes, results) {
  const screenshotsDir = path.join(path.dirname(outputPath), 'screenshots');

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function toDataUrl(sceneName) {
    const p = path.join(screenshotsDir, `${sceneName}.png`);
    if (!fs.existsSync(p)) return null;
    return 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
  }

  const sceneResults = Object.entries(results)
    .filter(([k]) => !k.startsWith('__'))
    .map(([, v]) => v);

  const durations = sceneResults.filter(r => r?.durationMs != null).map(r => r.durationMs);
  const avgMs     = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
  const passed    = sceneResults.filter(r => r?.status === 'pass').length;
  const failed    = sceneResults.filter(r => r?.status === 'fail').length;
  const untested  = scenes.length - sceneResults.filter(r => r?.status).length;
  const meta      = results.__meta ?? null;

  // Group by theme
  const groups = [], groupMap = {};
  for (const s of scenes) {
    const key = s.theme || 'other';
    if (!groupMap[key]) { groupMap[key] = []; groups.push(key); }
    groupMap[key].push(s);
  }

  function renderCard(s) {
    const r       = results[s.name];
    const status  = !r ? 'untested' : r.status;
    const dataUrl = toDataUrl(s.name);
    const dur     = r?.durationMs != null ? fmtMs(r.durationMs) : null;
    const errText = r?.error ? r.error.slice(0, 120) : null;
    const tested  = r?.lastTested ? new Date(r.lastTested).toLocaleString() : null;
    const badgeClass = { pass: 'badge-pass', fail: 'badge-fail', untested: 'badge-new' }[status] ?? 'badge-new';
    const badgeLabel = { pass: '✓ PASS', fail: '✗ FAIL', untested: '— NEW' }[status] ?? '—';
    const imgHtml = dataUrl
      ? `<img src="${dataUrl}" alt="${esc(s.name)}" class="card-shot">`
      : `<div class="card-no-shot">No screenshot</div>`;
    return `<div class="card ${status}">
  <div class="card-badge ${badgeClass}">${badgeLabel}${dur ? `<span class="badge-time">${dur}</span>` : ''}</div>
  ${imgHtml}
  <div class="card-body">
    <div class="card-board">${esc(s.board)}</div>
    <div class="card-theme">${esc(s.theme)}</div>
    ${tested ? `<div class="card-tested">${tested}</div>` : ''}
    ${errText ? `<div class="card-error">${esc(errText)}</div>` : ''}
  </div>
</div>`;
  }

  const sectionsHtml = groups.map(theme => {
    const gs = groupMap[theme];
    const gPass = gs.filter(s => results[s.name]?.status === 'pass').length;
    const gFail = gs.filter(s => results[s.name]?.status === 'fail').length;
    const statusStr = gFail > 0
      ? `<span class="gsb fail">${gFail} failed</span>`
      : `<span class="gsb pass">${gPass}/${gs.length} passed</span>`;
    return `<section>
  <h2>${esc(theme)} ${statusStr}</h2>
  <div class="grid">${gs.map(renderCard).join('\n')}</div>
</section>`;
  }).join('\n');

  const totalTimeStr = meta?.totalDurationMs != null ? fmtMsTotal(meta.totalDurationMs) : null;
  const lastRunStr   = meta?.date ? new Date(meta.date).toLocaleString() : null;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Scene Test Report</title>
<style>
* { box-sizing:border-box; margin:0; padding:0; }
body { background:#0a0a12; color:#d1d5db; font-family:'Segoe UI',system-ui,sans-serif; padding:28px; }
h1 { color:#a78bfa; font-size:22px; margin-bottom:6px; }
.meta { font-size:12px; color:#4b5563; margin-bottom:20px; }
.summary { display:flex; gap:14px; flex-wrap:wrap; margin-bottom:28px; }
.stat { padding:14px 20px; border-radius:8px; min-width:100px; text-align:center; }
.stat-num { font-size:28px; font-weight:700; line-height:1; }
.stat-label { font-size:11px; opacity:.65; margin-top:4px; }
.s-total { background:#1a1a2e; color:#c4b5fd; } .s-pass { background:#052e16; color:#4ade80; }
.s-fail  { background:#2d0a0a; color:#f87171; } .s-new  { background:#1c1a10; color:#fbbf24; }
.s-avg   { background:#0f1a2e; color:#60a5fa; } .s-time { background:#1a0f2e; color:#c084fc; }
section { margin-bottom:36px; }
h2 { font-size:14px; font-weight:600; color:#9ca3af; border-left:3px solid #374151; padding-left:10px; margin-bottom:14px; display:flex; align-items:center; gap:8px; }
.gsb { font-size:11px; font-weight:600; padding:2px 8px; border-radius:10px; }
.gsb.pass { background:#052e16; color:#4ade80; } .gsb.fail { background:#2d0a0a; color:#f87171; }
.grid { display:flex; flex-wrap:wrap; gap:12px; }
.card { width:190px; background:#111827; border-radius:8px; overflow:hidden; border:1px solid #1f2937; transition:transform .15s; }
.card:hover { transform:scale(1.02); }
.card.pass { border-top:2px solid #16a34a; } .card.fail { border-top:2px solid #dc2626; }
.card.untested { border-top:2px solid #4b5563; opacity:.65; }
.card-badge { display:flex; align-items:center; justify-content:space-between; font-size:10px; font-weight:700; padding:5px 8px; letter-spacing:.4px; }
.badge-pass { background:#052e16; color:#4ade80; } .badge-fail { background:#2d0a0a; color:#f87171; }
.badge-new  { background:#1f2937; color:#9ca3af; } .badge-time { font-weight:400; opacity:.8; }
.card-shot  { width:100%; display:block; }
.card-no-shot { height:110px; background:#0d1117; display:flex; align-items:center; justify-content:center; color:#374151; font-size:11px; }
.card-body  { padding:8px; }
.card-board { font-size:13px; font-weight:600; color:#e5e7eb; }
.card-theme { font-size:11px; color:#6b7280; margin-top:1px; }
.card-tested { font-size:10px; color:#4b5563; margin-top:4px; }
.card-error { font-size:10px; color:#f87171; background:#1a0808; border-radius:3px; padding:3px 5px; margin-top:5px; word-break:break-word; }
</style>
</head>
<body>
<h1>Scene Test Report</h1>
<div class="meta">Generated: ${new Date().toLocaleString()}${lastRunStr ? '&ensp;·&ensp;Last run: ' + lastRunStr : ''}</div>
<div class="summary">
  <div class="stat s-total"><div class="stat-num">${scenes.length}</div><div class="stat-label">Total Scenes</div></div>
  <div class="stat s-pass"><div class="stat-num">${passed}</div><div class="stat-label">Passed</div></div>
  ${failed   > 0 ? `<div class="stat s-fail"><div class="stat-num">${failed}</div><div class="stat-label">Failed</div></div>` : ''}
  ${untested > 0 ? `<div class="stat s-new"><div class="stat-num">${untested}</div><div class="stat-label">Not Tested</div></div>` : ''}
  ${avgMs != null  ? `<div class="stat s-avg"><div class="stat-num">${fmtMs(avgMs)}</div><div class="stat-label">Avg / Scene</div></div>` : ''}
  ${totalTimeStr   ? `<div class="stat s-time"><div class="stat-num">${totalTimeStr}</div><div class="stat-label">Total Time</div></div>` : ''}
</div>
${sectionsHtml}
</body>
</html>`;

  fs.writeFileSync(outputPath, html, 'utf8');
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const { chromium } = require(path.join(TESTING_DIR, 'node_modules', 'playwright'));

  if (!fs.existsSync(path.join(BUILD_DIR, 'index.html'))) {
    console.error('❌ Test build not found. Run: node starter-kit/testing/build-test.js');
    process.exit(1);
  }

  const manifest    = JSON.parse(fs.readFileSync(path.join(STARTER_KIT, 'mass-build', 'manifest.json'), 'utf8'));
  const resultsPath = path.join(TESTING_DIR, 'results.json');
  const results     = fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, 'utf8')) : {};

  const args        = process.argv.slice(2);
  const forceAll    = args.includes('--all');
  const forceArg    = args.find(a => a.startsWith('--scenes='));
  const forceScenes = forceArg ? forceArg.split('=')[1].split(',') : null;

  // Determine which scenes need testing
  const toTest = [];
  for (const scene of manifest.scenes) {
    // If --scenes list was given, hard-filter: skip anything not in it
    if (forceScenes && !forceScenes.includes(scene.name)) continue;

    const sceneFile = findSceneFile(scene.name);
    if (!sceneFile) { console.log(`⚠️  Scene file not found: ${scene.name}`); continue; }
    const hash   = sha256File(sceneFile);
    const stored = results[scene.name];
    const needsTest = forceAll
      || !stored
      || stored.hash !== hash
      || stored.status !== 'pass';
    if (needsTest) toTest.push({ scene, hash });
    else console.log(`✅ ${scene.name} (skip — unchanged + passing)`);
  }

  if (toTest.length === 0) {
    console.log('\nAll scenes up to date. Use --all to force re-test.\n');
    writeHtmlReport(path.join(TESTING_DIR, 'report.html'), manifest.scenes, results);
    return;
  }

  const total = toTest.length;
  console.log(`\nTesting ${total} scene(s)...\n`);
  progress({ type: 'start', total });

  // ── Setup (same as POC) ────────────────────────────────────────────────────
  console.log('  Injecting scene switcher…');
  injectSceneSwitcher();

  console.log(`  Starting HTTP server on port ${PORT}…`);
  const server = await startServer();
  const BASE_URL = `http://127.0.0.1:${PORT}`;

  const screenshotsDir = path.join(TESTING_DIR, 'screenshots');
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const browser    = await chromium.launch({ headless: true });
  const totalStart = Date.now();
  let passedThisRun = 0;
  let failedThisRun = 0;

  for (let idx = 0; idx < toTest.length; idx++) {
    const { scene, hash } = toTest[idx];
    const current   = idx + 1;
    const pctBefore = Math.round((idx / total) * 100);

    console.log(`🔄 [${current}/${total}] ${scene.name}`);
    progress({ type: 'scene', current, total, name: scene.name, pct: pctBefore });

    const page       = await browser.newPage();
    const sceneStart = Date.now();
    const events     = { DISPLAYED: false, CHALLENGE_STARTED: false };

    // Mock super_html so CTA/end-card code doesn't throw
    await page.addInitScript(() => {
      window.super_html = { download() {}, game_end() {} };
    });

    await page.setViewportSize(VIEWPORT);

    // Track console events with boolean flags (same as POC — no timeout promises)
    page.on('console', msg => {
      const text = msg.text().trim();
      if (text === 'DISPLAYED')         events.DISPLAYED = true;
      if (text === 'CHALLENGE_STARTED') events.CHALLENGE_STARTED = true;
    });

    const shotPath = path.join(screenshotsDir, `${scene.name}.png`);
    let errorMsg   = null;

    try {
      const url = `${BASE_URL}/?scene=${encodeURIComponent(scene.name)}`;
      await page.goto(url, { waitUntil: 'networkidle', timeout: 20_000 });

      // Wait for the game to fully render (same as POC)
      await page.waitForTimeout(5000);

      // Drag from tray (y≈82%) up to board (y≈50%) — same loop as POC
      const cx = VIEWPORT.width / 2;
      await page.mouse.move(cx, VIEWPORT.height * 0.82);
      await page.mouse.down();
      for (let step = 0; step <= 15; step++) {
        const y = VIEWPORT.height * 0.82 - step * (VIEWPORT.height * 0.32 / 15);
        await page.mouse.move(cx, y);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      await page.waitForTimeout(1200);

      await page.screenshot({ path: shotPath });

    } catch (e) {
      errorMsg = e.message;
      try { await page.screenshot({ path: shotPath }); } catch {}
    }

    await page.close().catch(() => {});

    // Decide pass/fail based on events (same as POC)
    if (!events.DISPLAYED)         errorMsg = (errorMsg ? errorMsg + ' | ' : '') + 'EVENT MISSING: DISPLAYED';
    if (!events.CHALLENGE_STARTED) errorMsg = (errorMsg ? errorMsg + ' | ' : '') + 'EVENT MISSING: CHALLENGE_STARTED';

    const durationMs = Date.now() - sceneStart;
    const status     = errorMsg ? 'fail' : 'pass';
    const pctAfter   = Math.round((current / total) * 100);

    results[scene.name] = { hash, lastTested: new Date().toISOString(), status, durationMs,
                             ...(errorMsg ? { error: errorMsg } : {}) };

    if (status === 'pass') {
      passedThisRun++;
      console.log(`  ✅ Pass  D:✓ CS:✓  (${fmtMs(durationMs)})`);
    } else {
      failedThisRun++;
      const evStr = `D:${events.DISPLAYED?'✓':'✗'} CS:${events.CHALLENGE_STARTED?'✓':'✗'}`;
      console.log(`  ❌ Fail  ${evStr}  (${fmtMs(durationMs)})  — ${errorMsg}`);
    }

    progress({ type: 'result', current, total, name: scene.name, pct: pctAfter, status, durationMs,
               ...(errorMsg ? { error: errorMsg } : {}) });
  }

  await browser.close();
  server.close();

  const totalDurationMs = Date.now() - totalStart;

  results.__meta = {
    date: new Date().toISOString(),
    totalDurationMs,
    testedCount: toTest.length,
    passed: passedThisRun,
    failed: failedThisRun,
  };

  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2), 'utf8');
  writeHtmlReport(path.join(TESTING_DIR, 'report.html'), manifest.scenes, results);

  const timeStr = fmtMsTotal(totalDurationMs);
  console.log(`\nReport → starter-kit/testing/report.html`);
  console.log(`\n${passedThisRun} passed  |  ${failedThisRun} failed  |  ${timeStr} total\n`);

  progress({ type: 'done', passed: passedThisRun, failed: failedThisRun, totalDurationMs });

  if (failedThisRun > 0) process.exit(1);
}

main().catch(err => {
  console.error(`\n❌ Test runner error: ${err.message}\n`);
  progress({ type: 'error', message: err.message });
  process.exit(1);
});
