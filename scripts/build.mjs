// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.split('=')[1] ?? 'all';
const dev = args.includes('--dev');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function readEnvFile(file) {
  const out = {};
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return out;
  for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const env = readEnvFile('.env.local');
const apiId = process.env.SIDERALE_API_ID || env.SIDERALE_API_ID || '';
const apiHash = process.env.SIDERALE_API_HASH || env.SIDERALE_API_HASH || '';
const hasKey = Boolean(apiId && apiHash);

const define = {
  'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production'),
  // Compile-time security switch (see src/main/engine/session-policy.ts):
  // production bundles get `false`, so the plaintext session fallback and the
  // `PLAIN` encode/decode helpers are removed from dist/main/index.cjs by DCE
  // (the test bundle in scripts/test.mjs defines it as `true`). There is no
  // runtime flag/env var that could re-enable the fallback in production.
  __SIDERALE_ALLOW_PLAINTEXT__: 'false',
  __SIDERALE_BUILD_API_ID__: JSON.stringify(apiId),
  __SIDERALE_BUILD_API_HASH__: JSON.stringify(apiHash),
  __SIDERALE_BUILD_HAS_KEY__: JSON.stringify(hasKey ? '1' : ''),
  __SIDERALE_BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  __SIDERALE_BUILD_VERSION__: JSON.stringify(pkg.version),
  __SIDERALE_BUILD_DEV__: JSON.stringify(dev ? '1' : ''),
};

const externalRuntime = ['electron'];

async function buildMain() {
  await build({
    entryPoints: [path.join(root, 'src/main/index.ts')],
    outfile: path.join(root, 'dist/main/index.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    packages: 'external',
    external: externalRuntime,
    sourcemap: false,
    minify: false,
    // Syntax-only minification: folds compile-time constants and removes dead
    // branches (e.g. the plaintext session fallback compiled out via
    // __SIDERALE_ALLOW_PLAINTEXT__) while keeping readable names/formatting.
    // The main bundle is the only place where the session vault lives, so this
    // is required for the "no plaintext fallback in production" guarantee.
    minifySyntax: true,
    define,
    logLevel: 'warning',
  });
}

async function buildPreload() {
  await build({
    entryPoints: [path.join(root, 'src/preload/index.ts')],
    outfile: path.join(root, 'dist/preload/index.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: externalRuntime,
    sourcemap: false,
    minify: false,
    define,
    logLevel: 'warning',
  });
}

async function buildRenderer() {
  fs.mkdirSync(path.join(root, 'dist/renderer'), { recursive: true });
  await build({
    entryPoints: [path.join(root, 'src/renderer/main.tsx')],
    outfile: path.join(root, 'dist/renderer/app.js'),
    bundle: true,
    platform: 'browser',
    target: 'chrome130',
    format: 'iife',
    jsx: 'automatic',
    sourcemap: dev,
    minify: false,
    define,
    loader: {
      '.svg': 'dataurl',
      '.png': 'dataurl',
      '.ico': 'dataurl',
      '.woff2': 'dataurl',
      '.woff': 'dataurl',
      '.json': 'json',
    },
    logLevel: 'warning',
  });

  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  fs.writeFileSync(path.join(root, 'dist/renderer/index.html'), html, 'utf8');

  for (const asset of ['tray.png', 'icon.png', 'logo.svg']) {
    const from = path.join(root, 'assets/brand', asset);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(root, 'dist/renderer', asset));
  }

  const devFlag = dev ? '1' : '0';
  fs.writeFileSync(
    path.join(root, 'dist/renderer/build-meta.json'),
    JSON.stringify({ version: pkg.version, date: new Date().toISOString(), hasKey, dev: devFlag }, null, 2),
  );
}

await fs.promises.mkdir(path.join(root, 'dist/main'), { recursive: true });
if (only === 'all' || only === 'main') await buildMain();
if (only === 'all' || only === 'preload') await buildPreload();
if (only === 'all' || only === 'renderer') await buildRenderer();

console.log(`[build] done (${only}) hasApiKey=${hasKey} dev=${dev}`);
