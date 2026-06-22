#!/usr/bin/env node
/**
 * setup.js — one-time install script for the Playable Ad Factory starter kit.
 * Run: node starter-kit/setup.js
 *
 * Checks and installs:
 *   1. Node.js >= 18
 *   2. npm install in testing/   → Playwright package
 *   3. npx playwright install chromium
 *   4. npm install in dashboard/ → Express package
 *   5. Cocos CLI exists at settings.json path
 */

'use strict';

const { execSync } = require('child_process');
const fs   = require('fs');
const path = require('path');

const STARTER_KIT = __dirname;

console.log('\n📦 Playable Ad Factory — Setup\n');

let allPassed = true;

function check(label, fn) {
  try {
    fn();
    console.log(`  ✅ ${label}`);
    return true;
  } catch (e) {
    console.log(`  ❌ ${label}: ${e.message}`);
    allPassed = false;
    return false;
  }
}

function run(cmd, cwd) {
  execSync(cmd, { cwd, stdio: 'inherit' });
}

// 1. Node version
check('Node.js >= 18', () => {
  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (major < 18) throw new Error(`Node ${process.version} is below minimum 18`);
});

// 2. Playwright package
check('npm install in testing/', () => {
  run('npm install', path.join(STARTER_KIT, 'testing'));
});

// 3. Playwright Chromium browser
check('Playwright Chromium browser', () => {
  run('npx playwright install chromium', path.join(STARTER_KIT, 'testing'));
});

// 4. Express package
check('npm install in dashboard/', () => {
  run('npm install', path.join(STARTER_KIT, 'dashboard'));
});

// 5. Cocos CLI
const settingsPath = path.join(STARTER_KIT, 'mass-build', 'settings.json');
if (fs.existsSync(settingsPath)) {
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  if (settings.cocosExe && !settings.cocosExe.includes('FILL_IN')) {
    check(`Cocos CLI at ${path.basename(settings.cocosExe)}`, () => {
      if (!fs.existsSync(settings.cocosExe)) {
        throw new Error(`Not found: ${settings.cocosExe}\nInstall Cocos Creator 3.8.7`);
      }
    });
  } else {
    console.log('  ⚠️  settings.json has placeholder cocosExe — run onboarding first');
  }
} else {
  console.log('  ⚠️  settings.json not found — run onboarding first');
}

console.log('');
if (allPassed) {
  console.log('✅ Setup complete!\n');
  console.log('   Start dashboard:  node starter-kit/dashboard/server.js');
  console.log('   Run tests:        node starter-kit/testing/run-tests.js --all');
  console.log('   Build all:        node starter-kit/mass-build/build-all.js\n');
} else {
  console.log('⚠️  Some checks failed. Fix the issues above and re-run setup.\n');
}
