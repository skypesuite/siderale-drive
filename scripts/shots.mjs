// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'artifacts', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const build = spawn(process.execPath, ['scripts/build.mjs'], { cwd: root, stdio: 'inherit' });
const code = await new Promise((resolve) => build.on('close', resolve));
if (code !== 0) process.exit(Number(code) || 1);

const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');

async function run(label, extraArgs) {
  const env = { ...process.env, SIDERALE_SHOTS_DIR: path.join(outDir, label), SIDERALE_TEST: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electronExe, ['.', ...extraArgs], { cwd: root, stdio: 'inherit', env });
  await new Promise((resolve) => child.on('close', resolve));
}

await run('login', ['--demo-login']);
await run('app', ['--demo']);
console.log(`[shots] saved to ${outDir}`);
