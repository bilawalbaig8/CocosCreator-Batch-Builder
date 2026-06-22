'use strict';

const fs   = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const MASS_BUILD_DIR = __dirname;
const STARTER_KIT    = path.resolve(MASS_BUILD_DIR, '..');
const PROJECT_ROOT   = path.resolve(STARTER_KIT, '..');

// ── Pure functions (exported for unit tests) ──────────────────────────────────

function buildNameFromPattern(pattern, tokens) {
  return Object.entries(tokens).reduce(
    (s, [k, v]) => s.replace(`{${k}}`, String(v)),
    pattern
  );
}

function resolveToken(token, target) {
  return token.replace('{target}', String(target));
}

if (require.main !== module) {
  module.exports = { buildNameFromPattern, resolveToken };
  return;
}

// ── I/O helpers ───────────────────────────────────────────────────────────────

function log(msg)  { process.stdout.write(msg + '\n'); }
function step(msg) { process.stdout.write(`\n[→] ${msg}\n`); }
function ok(msg)   { process.stdout.write(`  ✓ ${msg}\n`); }
function progress(obj) { process.stderr.write('PROGRESS:' + JSON.stringify(obj) + '\n'); }

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--([\w-]+)(?:=(.+))?$/);
    if (m) {
      const next = argv[i + 1];
      out[m[1]] = m[2] ?? (next && !next.startsWith('--') ? argv[++i] : true);
    }
  }
  return out;
}

function copyDir(src, dest) {
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function injectConfig(webMobileDir, config, title) {
  // Set <title> — superHTML uses it as filename prefix (strips "Cocos Creator | " prefix)
  const indexPath = path.join(webMobileDir, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
  fs.writeFileSync(indexPath, html, 'utf8');

  // Prepend config to polyfills.bundle.js — survives superHTML's inline-script stripping
  const polyfillsPath = path.join(webMobileDir, 'src', 'polyfills.bundle.js');
  const existing = fs.readFileSync(polyfillsPath, 'utf8');
  const configLine = `window.__PLAYABLE_CONFIG = ${JSON.stringify(config)};\n`;
  fs.writeFileSync(polyfillsPath, configLine + existing, 'utf8');
}

function runSuperHtml(superHtmlPath, cocosVersion, webMobileDir, outDir) {
  const buildPromise = new Promise((resolve, reject) => {
    try {
      fs.mkdirSync(outDir, { recursive: true });
      // superHTML uses a module-level config singleton; builds must run sequentially (not in parallel)
      const Build = require(superHtmlPath).default;
      new Build(cocosVersion, webMobileDir, outDir, () => resolve());
    } catch (e) {
      reject(e);
    }
  });
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('superHTML timed out after 5 minutes')), 300_000)
  );
  return Promise.race([buildPromise, timeoutPromise]);
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const manifest   = JSON.parse(fs.readFileSync(path.join(MASS_BUILD_DIR, 'manifest.json'),   'utf8'));
  const itersFile  = JSON.parse(fs.readFileSync(path.join(MASS_BUILD_DIR, 'iterations.json'), 'utf8'));
  const settings   = JSON.parse(fs.readFileSync(path.join(MASS_BUILD_DIR, 'settings.json'),   'utf8'));

  if (!settings.cocosExe) throw new Error('settings.json missing cocosExe');
  if (!settings.superHtmlBuild) throw new Error('settings.json missing superHtmlBuild');
  if (!settings.namingPattern) throw new Error('settings.json missing namingPattern');
  manifest.scenes.forEach((s, i) => {
    if (!s.uuid || s.uuid === '00000000-0000-0000-0000-000000000000')
      throw new Error(`manifest.json scene[${i}] ("${s.name}") has placeholder uuid — run onboarding first`);
  });

  const args = parseArgs(process.argv.slice(2));
  const selectedScenes = args.scenes     ? args.scenes.split(',')     : null;
  const selectedTokens = args.iterations ? args.iterations.split(',') : null;
  let   buildId        = parseInt(args.startId ?? settings.startingBuildId, 10);

  const scenes = manifest.scenes.filter(s => !selectedScenes || selectedScenes.includes(s.name));
  const iters  = itersFile.iterations.filter(i => !selectedTokens || selectedTokens.includes(i.token));

  if (scenes.length === 0) { log('No matching scenes. Check --scenes or manifest.json.'); return; }
  if (iters.length  === 0) { log('No matching iterations. Check --iterations or iterations.json.'); return; }

  const totalBuilds    = scenes.length * iters.length;
  let builtCount       = 0;
  let sceneIdx         = 0;
  const buildStartTime = Date.now();
  progress({ type: 'build-start', totalScenes: scenes.length, totalIters: iters.length, totalBuilds });

  const superHtmlPath = path.join(PROJECT_ROOT, settings.superHtmlBuild);
  if (!fs.existsSync(superHtmlPath)) {
    throw new Error(`superHTML not found: ${superHtmlPath}`);
  }

  log(`\nMass Build: ${scenes.length} scene(s) × ${iters.length} iteration(s), starting ID ${buildId}`);

  for (const scene of scenes) {
    sceneIdx++;
    const baseName     = `_base_${scene.theme}_${scene.board}`;
    const webMobileOut = path.join(PROJECT_ROOT, 'build', baseName, 'web-mobile');

    step(`Cocos CLI build: ${scene.name}`);
    log(`  Output → build/${baseName}/web-mobile/`);
    log(`  ⏳ Cocos CLI running — may take 2-10 min, no output until complete…`);
    const cocosStart = Date.now();
    progress({ type: 'cocos-start', scene: scene.name, sceneIdx, totalScenes: scenes.length });

    const buildOpts = [
      `platform=web-mobile`,
      `buildPath=project://build/${baseName}`,
      `startScene=${scene.uuid}`,
      'debug=false',
      'md5Cache=false',
      'nativeCodeBundleMode=asmjs',
    ].join(';');

    const result = spawnSync(
      settings.cocosExe,
      ['--project', PROJECT_ROOT, '--build', buildOpts],
      { stdio: 'inherit', timeout: 600_000 }
    );

    // Cocos CLI exits code 36 on success — check folder, not exit code
    if (!fs.existsSync(webMobileOut)) {
      throw new Error(`Cocos build failed (exit ${result.status}) — not found: ${webMobileOut}`);
    }
    ok(`Base build → ${webMobileOut}`);
    progress({ type: 'cocos-done', scene: scene.name, sceneIdx, durationMs: Date.now() - cocosStart });

    let iterIdx = 0;
    for (const iter of iters) {
      iterIdx++;
      const resolvedToken = resolveToken(iter.token, scene.target);
      const buildName     = buildNameFromPattern(settings.namingPattern, {
        prefix: settings.namingPrefix,
        board:  scene.board,
        id:     String(buildId++),
        token:  resolvedToken,
        theme:  scene.theme,
      });

      const tempDir  = path.join(PROJECT_ROOT, 'build', `_temp_${scene.board}_${scene.theme}_${resolvedToken}`);
      const finalDir = path.join(PROJECT_ROOT, 'build', buildName);

      log(`\n  → ${buildName}`);
      const variantStart = Date.now();
      progress({ type: 'variant-start', buildName, scene: scene.name, sceneIdx, iterIdx, token: resolvedToken, builtCount, totalBuilds });
      copyDir(webMobileOut, tempDir);
      injectConfig(tempDir, iter.config, buildName);

      log(`    Running superHTML...`);
      let _hbSec = 0;
      const _hb = setInterval(() => { _hbSec += 5; log(`    ⏳ Packaging... ${_hbSec}s`); }, 5000);
      try { await runSuperHtml(superHtmlPath, settings.cocosVersion, tempDir, finalDir); }
      finally { clearInterval(_hb); }

      fs.rmSync(tempDir, { recursive: true, force: true });
      ok(`Done → build/${buildName}/`);
      builtCount++;
      progress({ type: 'variant-done', buildName, scene: scene.name, token: resolvedToken, builtCount, totalBuilds, pct: Math.round(builtCount / totalBuilds * 100), durationMs: Date.now() - variantStart });
    }
  }

  progress({ type: 'build-complete', totalBuilt: builtCount, totalBuilds, totalDurationMs: Date.now() - buildStartTime });
  log('\n✅ All builds complete.\n');
}

main().catch(err => {
  process.stderr.write(`\n❌ Build failed: ${err.message}\n`);
  process.exit(1);
});
