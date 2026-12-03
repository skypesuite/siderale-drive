// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(root, 'artifacts');
const dataDir = path.join(artifactDir, 'selftest-data');
const outFile = path.join(artifactDir, 'drive-selftest.json');
fs.mkdirSync(artifactDir, { recursive: true });
fs.rmSync(dataDir, { recursive: true, force: true });
fs.rmSync(outFile, { force: true });

const build = spawn(process.execPath, ['scripts/build.mjs'], { cwd: root, stdio: 'inherit' });
const code = await new Promise((resolve) => build.on('close', resolve));
if (code !== 0) process.exit(Number(code) || 1);

const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const env = {
  ...process.env,
  SIDERALE_LOCAL_TEST: '1',
  SIDERALE_DATA_DIR: dataDir,
  SIDERALE_SELFTEST_OUT: outFile,
};
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronExe, ['.', '--local-test', '--drive-selftest'], { cwd: root, stdio: 'inherit', env });
child.on('close', (exitCode) => {
  console.log(`[drive-selftest] app exit code: ${exitCode}`);
  if (fs.existsSync(outFile)) {
    console.log(fs.readFileSync(outFile, 'utf8'));
    const result = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    process.exit(result.ok ? 0 : 1);
  }
  console.error('[drive-selftest] no result file produced');
  process.exit(1);
});
