// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Single entry point that runs every automated gate and prints a summary.
 * Integration checks that need a live Telegram account are intentionally not
 * here: they require the owner's API credentials and a real account.
 */
const steps = [
  { name: 'TypeScript typecheck', command: ['scripts/typecheck.mjs'], required: true },
  { name: 'Production build', command: ['scripts/build.mjs'], required: true },
  { name: 'Unit + integration tests', command: ['scripts/test.mjs'], required: true },
  { name: 'Mount subsystem (WebDAV + rclone)', command: ['scripts/test-mount.mjs'], required: true },
  { name: 'Drive self-test (needs WinFsp)', command: ['scripts/drive-selftest.mjs'], required: false },
];

const results = [];
for (const step of steps) {
  console.log(`\n=== ${step.name} ===`);
  const child = spawn(process.execPath, step.command, { stdio: 'inherit', env: { ...process.env } });
  const code = await new Promise((resolve) => child.on('close', resolve));
  results.push({ name: step.name, code, required: step.required });
  if (code !== 0 && step.required) break;
}

console.log('\n=== SUMMARY ===');
for (const result of results) {
  console.log(`${result.code === 0 ? 'PASS' : result.required ? 'FAIL' : 'SKIP/FAIL'}  ${result.name} (exit ${result.code})`);
}
const failedRequired = results.some((result) => result.required && result.code !== 0);
fs.mkdirSync('artifacts', { recursive: true });
fs.writeFileSync('artifacts/verify-all.json', JSON.stringify(results, null, 2));
process.exit(failedRequired ? 1 : 0);
