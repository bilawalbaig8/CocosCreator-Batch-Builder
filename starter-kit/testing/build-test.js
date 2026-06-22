#!/usr/bin/env node
/**
 * build-test.js — builds a test version of the game via Cocos CLI.
 *
 * Includes ALL scenes from manifest.json so the Playwright runner can switch
 * between scenes without rebuilding.
 *
 * Output: <project-root>/build/web-test/web-mobile/
 *
 * Run: node starter-kit/testing/build-test.js
 */

'use strict';

const { spawnSync } = require('child_process');
const fs   = require('fs');
const path = require('path');

const TESTING_DIR  = __dirname;
const STARTER_KIT  = path.resolve(TESTING_DIR, '..');
const PROJECT_ROOT = path.resolve(STARTER_KIT, '..');

const manifest      = JSON.parse(fs.readFileSync(path.join(STARTER_KIT, 'mass-build', 'manifest.json'),  'utf8'));
const buildSettings = JSON.parse(fs.readFileSync(path.join(TESTING_DIR, 'build-settings.json'), 'utf8'));
const settings      = JSON.parse(fs.readFileSync(path.join(STARTER_KIT, 'mass-build', 'settings.json'),  'utf8'));

// Optional --scenes=name1,name2 flag to build only specific scenes
const scenesArg   = process.argv.find(a => a.startsWith('--scenes='));
const sceneFilter = scenesArg ? scenesArg.slice('--scenes='.length).split(',').filter(Boolean) : null;

const uuids = manifest.scenes
  .filter(s => !sceneFilter || sceneFilter.includes(s.name))
  .map(s => s.uuid);

if (uuids.length === 0) {
  console.error('No matching scenes found. Check manifest.json or --scenes filter.');
  process.exit(1);
}

const buildOpts = [
  `platform=${buildSettings.platform}`,
  `buildPath=${buildSettings.buildPath}`,
  `outputName=${buildSettings.outputName}`,
  `debug=${buildSettings.debug}`,
  `md5Cache=${buildSettings.md5Cache}`,
  `skipCompressTexture=${buildSettings.skipCompressTexture}`,
  `nativeCodeBundleMode=${buildSettings.nativeCodeBundleMode}`,
  `includeScenes=${uuids.join(';')}`,
].join(';');

console.log(`\nBuilding test version with ${uuids.length} scene(s)...`);
console.log(`Output → build/web-test/web-mobile/\n`);

const result = spawnSync(
  settings.cocosExe,
  ['--project', PROJECT_ROOT, '--build', buildOpts],
  { stdio: 'inherit', timeout: 600_000 }
);

const testOut = path.join(PROJECT_ROOT, 'build', 'web-test', 'web-mobile');
if (!fs.existsSync(testOut)) {
  console.error(`\n❌ Build failed (exit ${result.status}) — not found: ${testOut}`);
  process.exit(1);
}

console.log(`\n✅ Test build complete → ${testOut}`);
