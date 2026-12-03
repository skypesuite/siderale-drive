#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Siderale Drive - mount subsystem test runner.
 *
 * 1. Bundles src/main/mount/index.ts to a temporary ESM file with esbuild
 *    (no dependencies beyond the installed devDependencies).
 * 2. Runs tests/mount/*.test.mjs with node:test against the real bundled
 *    WebDAV server and the official bundled rclone.exe.
 * 3. Prints a clear PASS/FAIL summary and the rclone command evidence.
 *
 * Usage:
 *   node scripts/test-mount.mjs                 # all suites
 *   node scripts/test-mount.mjs --only=webdav   # one suite (substring match)
 *   node scripts/test-mount.mjs --only=rclone
 *   node scripts/test-mount.mjs --keep          # keep temp dirs + evidence
 *   node scripts/test-mount.mjs --rclone=<path> # use a specific rclone.exe
 */
import { build } from 'esbuild';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = args.find((argument) => argument.startsWith('--only='))?.split('=')[1] ?? null;
const keep = args.includes('--keep');
const rcloneOverride = args.find((argument) => argument.startsWith('--rclone='))?.split('=')[1] ?? null;

const testsDir = path.join(root, 'tests', 'mount');
const mountIndex = path.join(root, 'src', 'main', 'mount', 'index.ts');
const rclonePath = path.resolve(rcloneOverride ?? path.join(root, 'vendor', 'rclone', 'rclone.exe'));

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const runDir = path.join(root, 'tmp', 'mount-tests', stamp);
const bundleFile = path.join(runDir, 'mount-bundle.mjs');
const testRootDir = path.join(runDir, 'test-tmp');
const evidenceFile = path.join(runDir, 'rclone-evidence.jsonl');

function fail(message) {
  console.error(`\n[test-mount] ERROR: ${message}`);
  process.exit(1);
}

function runCaptured(command, commandArgs) {
  try {
    return execFileSync(command, commandArgs, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return error && typeof error.stdout === 'string' ? error.stdout : '';
  }
}

function rcloneVersionLabel() {
  const output = runCaptured(rclonePath, ['version']);
  const match = /^rclone v([0-9][^\s]*)/m.exec(output);
  return match ? `v${match[1]}` : 'unknown';
}

function winfspLabel() {
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const dll = path.join(programFilesX86, 'WinFsp', 'bin', 'winfsp-x64.dll');
  if (!fs.existsSync(dll)) return 'not installed (mount will exercise the early-failure path)';
  const quoted = dll.replace(/'/g, "''");
  const fileVersion = runCaptured('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `(Get-Item -LiteralPath '${quoted}').VersionInfo.FileVersion`,
  ]);
  // PE FileVersion may carry a build/git suffix (e.g. "2.2.26323.ada6de1");
  // show the clean numeric driver version, exactly as detectWinFsp reports it.
  const match = /(\d+\.\d+\.\d+)/.exec(fileVersion);
  return match
    ? `installed (v${match[1]}) - a real drive-letter mount will be exercised`
    : 'installed (version unknown) - a real drive-letter mount will be exercised';
}

if (!fs.existsSync(mountIndex)) fail(`mount module not found: ${mountIndex}`);
if (!fs.existsSync(testsDir)) fail(`test directory not found: ${testsDir}`);
if (!fs.existsSync(rclonePath)) fail(`bundled rclone.exe not found: ${rclonePath}`);

const testFiles = fs
  .readdirSync(testsDir)
  .filter((name) => name.endsWith('.test.mjs'))
  .filter((name) => (only ? name.includes(only) : true))
  .sort();
if (testFiles.length === 0) fail(`no test files matched --only=${only}`);

fs.mkdirSync(testRootDir, { recursive: true });
fs.writeFileSync(evidenceFile, '', 'utf8');

console.log('Siderale Drive - mount subsystem tests');
console.log(`  node:    ${process.version} (${process.execPath})`);
console.log(`  rclone:  ${rclonePath} (${rcloneVersionLabel()})`);
console.log(`  WinFsp:  ${winfspLabel()}`);
console.log(`  bundle:  ${bundleFile}`);
console.log('');

try {
  await build({
    entryPoints: [mountIndex],
    outfile: bundleFile,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    sourcemap: false,
    logLevel: 'warning',
    external: ['electron'],
  });
} catch (error) {
  fail(`esbuild failed: ${error instanceof Error ? error.message : String(error)}`);
}

const nodeDir = path.dirname(process.execPath);
const childEnv = {
  ...process.env,
  PATH: `${nodeDir}${path.delimiter}${process.env.PATH ?? ''}`,
  MOUNT_TEST_PROJECT_ROOT: root,
  MOUNT_TEST_BUNDLE: bundleFile,
  MOUNT_TEST_ROOT: testRootDir,
  MOUNT_TEST_EVIDENCE: evidenceFile,
  MOUNT_TEST_RUN_DIR: runDir,
  SIDERALE_RCLONE: rclonePath,
};

const nodeArgs = ['--test', '--test-concurrency=1', '--test-reporter=spec'];
for (const file of testFiles) nodeArgs.push(path.join(testsDir, file));

console.log(`suites: ${testFiles.join(', ')}`);
console.log(`$ node ${nodeArgs.join(' ')}\n`);

const startedAt = Date.now();
const child = spawn(process.execPath, nodeArgs, {
  cwd: root,
  env: childEnv,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let output = '';
for (const [stream, target] of [
  [child.stdout, process.stdout],
  [child.stderr, process.stderr],
]) {
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    output += chunk;
    target.write(chunk);
  });
}

const exitCode = await new Promise((resolve) => {
  child.once('close', (code) => resolve(code ?? 1));
  child.once('error', (error) => {
    console.error(`[test-mount] failed to spawn node --test: ${error.message}`);
    resolve(1);
  });
});
const durationMs = Date.now() - startedAt;

/** Robust enough for the Node spec reporter (works with or without colours). */
function summaryNumber(label) {
  const matches = [...output.matchAll(new RegExp(`^\\s*ℹ\\s*${label}\\s+(\\d+)`, 'gm'))];
  if (matches.length === 0) return null;
  return Number(matches[matches.length - 1][1]);
}

const total = summaryNumber('tests');
const passed = summaryNumber('pass');
const failed = summaryNumber('fail');
const durationFromReporter = summaryNumber('duration_ms');
const suitesFailed = summaryNumber('suites') ?? 0;

console.log('\n============================================================');
console.log(' Siderale Drive mount test summary');
console.log('------------------------------------------------------------');
if (total === null) {
  console.log(' Could not parse the node:test summary - see the output above.');
} else {
  console.log(` suites:   ${testFiles.length - suitesFailed}/${testFiles.length}`);
  console.log(` tests:    ${total}`);
  console.log(` pass:     ${passed ?? '?'}`);
  console.log(` fail:     ${failed ?? '?'}`);
  console.log(` duration: ${Math.round((durationFromReporter ?? durationMs) / 1000)}s (wall ${Math.round(durationMs / 1000)}s)`);
}

const evidence = readEvidence();
if (evidence.length > 0) {
  const rcloneCommands = evidence.filter((entry) => entry.kind === 'rclone');
  console.log('------------------------------------------------------------');
  console.log(` rclone integration evidence: ${rcloneCommands.length} real rclone commands`);
  for (const entry of rcloneCommands.slice(0, 16)) {
    console.log(`  exit=${entry.exitCode} ${String(entry.durationMs ?? '?').padStart(5)}ms  rclone ${(entry.args ?? []).join(' ')}`);
  }
  if (rcloneCommands.length > 16) console.log(`  ... and ${rcloneCommands.length - 16} more`);
  const failedCommands = rcloneCommands.filter((entry) => entry.exitCode !== 0);
  if (failedCommands.length > 0) {
    console.log(`  WARNING: ${failedCommands.length} rclone command(s) exited non-zero:`);
    for (const entry of failedCommands.slice(0, 5)) {
      console.log(`   -> rclone ${(entry.args ?? []).join(' ')}\n      ${entry.stderr ?? ''}`);
    }
  }
  console.log(` evidence file: ${evidenceFile}`);
}

const ok = exitCode === 0 && (failed === null || failed === 0) && suitesFailed === 0;
console.log('------------------------------------------------------------');
console.log(ok ? ' RESULT: PASS' : ' RESULT: FAIL');
console.log(` test workspace: ${runDir}`);
console.log('============================================================\n');

if (!ok) {
  const tail = output.trim().split(/\r?\n/).slice(-50).join('\n');
  console.log('Last lines of test output:\n');
  console.log(tail);
}

if (!keep) {
  try {
    fs.rmSync(runDir, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

process.exit(ok ? 0 : 1);

function readEvidence() {
  try {
    return fs
      .readFileSync(evidenceFile, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}
