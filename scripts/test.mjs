// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const onlyUnit = !args.includes('--e2e');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

const testDir = path.join(root, 'tests');
const files = walk(testDir).filter((file) => (onlyUnit ? file.includes(`${path.sep}unit${path.sep}`) : true));
if (files.length === 0) {
  console.error('No test files found');
  process.exit(1);
}

const outDir = path.join(root, 'dist', 'tests');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const file of files) {
  const name = path.relative(testDir, file).replace(/[\\/]/g, '-').replace(/\.tsx?$/, '');
  await build({
    entryPoints: [file],
    outfile: path.join(outDir, `${name}.test.cjs`),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron'],
    sourcemap: false,
    logLevel: 'warning',
    // Compile-time security switch (mirror of scripts/build.mjs): only the test
    // bundle enables the plaintext session fallback so the vault round-trip can
    // be exercised without DPAPI/Electron. Production builds always inline
    // `false` and dead-code-eliminate the fallback.
    define: { __SIDERALE_ALLOW_PLAINTEXT__: 'true' },
  });
}

const builtTests = fs
  .readdirSync(outDir)
  .filter((name) => name.endsWith('.test.cjs'))
  .map((name) => path.join(outDir, name));

const child = spawn(process.execPath, ['--test', '--test-force-exit', '--test-reporter=spec', ...builtTests], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: '' },
});
child.on('close', (code) => process.exit(code ?? 1));
