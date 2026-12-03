// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

const buildArgs = ['scripts/build.mjs'];
if (args.includes('--demo')) buildArgs.push('--dev');
const build = spawn(process.execPath, buildArgs, { cwd: root, stdio: 'inherit' });
const code = await new Promise((resolve) => build.on('close', resolve));
if (code !== 0) process.exit(Number(code) || 1);

const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
if (!fs.existsSync(electronExe)) {
  console.error('Electron binary missing. Run: node node_modules/electron/install.js');
  process.exit(1);
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronExe, ['.', ...args], { cwd: root, stdio: 'inherit', env });
child.on('close', (exitCode) => process.exit(exitCode ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill());
}
