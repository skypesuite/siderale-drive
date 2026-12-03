// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runs the real-Telegram acceptance harness against the official TEST data
 * centres, with a dedicated test account and a dedicated data directory.
 *
 * Credentials: the app's DPAPI-encrypted credentials.bin is read IN PLACE from
 * the normal app data directory through CredentialsService under Electron. It is
 * never copied, printed or written to the repository. Nothing is written to the
 * user's data directory.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(root, 'artifacts');
const dataDir = path.join(artifactDir, 'testdc-data');
const outFile = path.join(artifactDir, 'telegram-dc-test.json');
const appDataDir = path.join(os.homedir(), 'AppData', 'Roaming', 'Siderale Drive');

fs.mkdirSync(artifactDir, { recursive: true });
fs.rmSync(dataDir, { recursive: true, force: true });
fs.rmSync(outFile, { force: true });

if (!fs.existsSync(path.join(appDataDir, 'credentials.bin'))) {
  console.error(`[test-dc] credentials.bin not found in ${appDataDir} (open the app once and save API credentials)`);
  process.exit(2);
}

// Never run two instances at the same time (the harness uses its own data dir,
// but Electron's single-instance lock is shared).
try {
  const { execFileSync } = await import('node:child_process');
  execFileSync('taskkill', ['/IM', 'Siderale Drive.exe', '/F'], { stdio: 'ignore' });
} catch {
  /* app was not running */
}

const build = spawn(process.execPath, ['scripts/build.mjs'], { cwd: root, stdio: 'inherit' });
const buildCode = await new Promise((resolve) => build.on('close', resolve));
if (buildCode !== 0) process.exit(Number(buildCode) || 1);

const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const env = {
  ...process.env,
  SIDERALE_TELEGRAM_TEST_DC: '1',
  SIDERALE_TEST_SIGNUP: '1',
  SIDERALE_DATA_DIR: dataDir,
  SIDERALE_CREDENTIALS_DIR: appDataDir,
  SIDERALE_DC_OUT: outFile,
  SIDERALE_DC_PHONE: process.env.SIDERALE_DC_PHONE || '9996621234',
  SIDERALE_DC_CODE: process.env.SIDERALE_DC_CODE || '22222',
  ...(process.env.SIDERALE_DC_PASSWORD ? { SIDERALE_DC_PASSWORD: process.env.SIDERALE_DC_PASSWORD } : {}),
  ...(process.env.SIDERALE_TEST_DC_ID
    ? {
        SIDERALE_TEST_DC_ID: process.env.SIDERALE_TEST_DC_ID,
        SIDERALE_TEST_DC_ADDRESS: process.env.SIDERALE_TEST_DC_ADDRESS,
        SIDERALE_TEST_DC_PORT: process.env.SIDERALE_TEST_DC_PORT,
      }
    : {}),
  SIDERALE_TEST: '1',
};
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronExe, ['.', '--telegram-dc-harness'], { cwd: root, stdio: 'inherit', env });
child.on('close', (code) => {
  console.log(`[test-dc] harness exit code: ${code}`);
  if (fs.existsSync(outFile)) {
    const result = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  console.error('[test-dc] no result file produced');
  process.exit(1);
});
