#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Verifies that the plaintext Telegram-session fallback is NOT present in the
 * production build.
 *
 * The fallback is a test-only, compile-time feature: `scripts/build.mjs` defines
 * `__SIDERALE_ALLOW_PLAINTEXT__ = false`, so esbuild's syntax minification
 * removes the plaintext save/load branches together with `encodePlaintextSession`
 * / `decodePlaintextSession`, and no environment variable can re-enable it.
 *
 * Usage (after `node scripts/build.mjs`; for a packaged release also run
 * `pnpm pack:dir` / `npm run pack:dir` so the asar is rebuilt first):
 *
 *   node scripts/verify-no-plaintext.mjs
 *   node scripts/verify-no-plaintext.mjs --asar release/win-unpacked/resources/app.asar
 *
 * Exit code 0 = clean, 1 = forbidden fallback found (or build missing).
 * It is intentionally NOT part of `scripts/test.mjs`: the full check needs a
 * production build, which is slower than the unit-test suite.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

/** Strings that must never appear in a production bundle. */
const FORBIDDEN = [
  {
    needle: 'SIDERALE_ALLOW_PLAINTEXT_SESSION',
    why: 'runtime/env plaintext escape hatch (removed: must be a compile-time define only)',
  },
  {
    needle: 'encodePlaintextSession',
    why: 'plaintext session writer (must be dead-code-eliminated in production)',
  },
  {
    needle: 'decodePlaintextSession',
    why: 'plaintext session reader (must be dead-code-eliminated in production)',
  },
  {
    needle: 'Plaintext Telegram session accepted',
    why: 'plaintext session accept branch/log message (test bundle only)',
  },
];

/** @type {Array<{ label: string; file: string; required: boolean }>} */
const targets = [];
const explicitAsar = args.find((a) => a.startsWith('--asar='))?.split('=')[1];
if (explicitAsar) {
  targets.push({ label: 'app.asar (explicit)', file: path.resolve(root, explicitAsar), required: true });
}

const mainBundle = path.join(root, 'dist', 'main', 'index.cjs');
targets.push({ label: 'main bundle', file: mainBundle, required: true });

for (const rel of ['dist/preload/index.cjs', 'dist/renderer/app.js']) {
  const file = path.join(root, rel);
  if (fs.existsSync(file)) targets.push({ label: rel, file, required: false });
}

// Auto-discover packaged asar files (electron-builder output) unless one was
// passed explicitly.
if (!explicitAsar) {
  const releaseDir = path.join(root, 'release');
  const found = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'app.asar') found.push(full);
    }
  };
  walk(releaseDir);
  for (const file of found) targets.push({ label: 'app.asar (auto-discovered)', file, required: false });
}

if (!fs.existsSync(mainBundle)) {
  console.error('[verify-no-plaintext] FAIL: dist/main/index.cjs not found. Run `node scripts/build.mjs` first.');
  process.exit(1);
}

let failures = 0;
for (const target of targets) {
  if (!fs.existsSync(target.file)) {
    if (target.required) {
      console.error(`[verify-no-plaintext] FAIL: missing ${target.label}: ${target.file}`);
      failures += 1;
    } else {
      console.log(`[verify-no-plaintext] skip (not found): ${target.label} → ${path.relative(root, target.file)}`);
    }
    continue;
  }
  const buffer = fs.readFileSync(target.file);
  const hits = FORBIDDEN.filter(({ needle }) => buffer.includes(Buffer.from(needle, 'utf8')));
  const size = (buffer.length / 1024).toFixed(1);
  const rel = path.relative(root, target.file);
  if (hits.length === 0) {
    console.log(`[verify-no-plaintext] OK   ${target.label}: ${rel} (${size} KiB)`);
  } else {
    failures += 1;
    console.error(`[verify-no-plaintext] FAIL ${target.label}: ${rel} (${size} KiB)`);
    for (const hit of hits) console.error(`  - found "${hit.needle}" → ${hit.why}`);
  }
}

if (failures > 0) {
  console.error(`\n[verify-no-plaintext] ${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\n[verify-no-plaintext] production build is free of the plaintext session fallback.');
