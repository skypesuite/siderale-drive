// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Runs the 1.1.0 permanent-deletion / privacy test suites only.
 *
 *   node scripts/test-deletion.mjs            # deletion, queue, tombstones, logs, backend
 *   node scripts/test-deletion.mjs --all      # every tests/unit suite (same as scripts/test.mjs)
 *
 * The full project runner (`node scripts/test.mjs`) already discovers these
 * files; this script exists to iterate on the backend work in isolation.
 */
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const all = process.argv.includes('--all');
const wanted = ['deletion.test.ts', 'log-privacy.test.ts', 'backend-deletion.test.ts'];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

const testDir = path.join(root, 'tests');
const files = walk(testDir).filter((file) => file.includes(`${path.sep}unit${path.sep}`) && (all || wanted.some((name) => file.endsWith(name))));
if (files.length === 0) {
  console.error('No deletion test files found');
  process.exit(1);
}

const outDir = path.join(root, 'dist', 'tests-deletion');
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
  });
}

const builtTests = fs
  .readdirSync(outDir)
  .filter((name) => name.endsWith('.test.cjs'))
  .map((name) => path.join(outDir, name));

console.log(`[test-deletion] running ${builtTests.length} file(s)`);
const child = spawn(process.execPath, ['--test', '--test-force-exit', '--test-reporter=spec', ...builtTests], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: '' },
});
child.on('close', (code) => process.exit(code ?? 1));
