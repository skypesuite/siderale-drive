// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * MountManager orchestration tests.
 *
 * WinFsp is not installed on this machine, so a real mount cannot be completed
 * here. These tests cover everything around it:
 *
 *  - init()/status()/dispose() lifecycle and the WebDAV server,
 *  - stable structured error codes for invalid letters, busy letters, missing
 *    driver and early rclone failures,
 *  - token rotation on every mount attempt and on unmount,
 *  - config hygiene under dataDir/mount and "never log the token",
 *  - status/log event hooks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FakeProvider, createTestLogger, loadMountModule, tempDir } from './helpers.mjs';

let mount;
let manager;
let logger;
let dataDir;
let events;
let logEvents;

function makeManager(options = {}) {
  const provider = new FakeProvider().addFile('/readme.txt', 'hello from the provider');
  const managerInstance = new mount.MountManager({
    dataDir,
    logger,
    provider,
    options: { readinessTimeoutMs: 30000, pollIntervalMs: 100, unmountTimeoutMs: 8000, ...options },
  });
  managerInstance.onStatusChange((status) => events.push(status));
  managerInstance.onLog((event) => logEvents.push(event));
  return managerInstance;
}

function freeLetter() {
  const used = new Set(mount.listUsedDriveLetters());
  const system = String(process.env.SystemDrive ?? 'C:').toUpperCase().slice(0, 2);
  for (const letter of ['Q', 'R', 'T', 'U', 'V', 'W', 'X', 'Y', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P']) {
    const candidate = `${letter}:`;
    if (!used.has(candidate) && candidate !== system) return candidate;
  }
  throw new Error('No free drive letter available for the test');
}

test.before(async () => {
  mount = await loadMountModule();
});

test.beforeEach(async () => {
  dataDir = tempDir('manager-data');
  logger = createTestLogger();
  events = [];
  logEvents = [];
  manager = makeManager();
  await manager.init();
});

test.afterEach(async () => {
  if (manager) await manager.dispose();
  manager = null;
});

// --------------------------------------------------------------------------
// Lifecycle / status
// --------------------------------------------------------------------------

test('init() starts the WebDAV server and reports the mount pipeline state', async () => {
  const info = await manager.init();
  assert.ok(Number.isInteger(info.port) && info.port > 0, 'server bound to a port');
  assert.ok(info.url, 'diagnostic URL is available');
  const tokenSegment = info.url.split('/')[3];
  assert.ok(mount.isTokenShaped(tokenSegment), 'URL contains a capability token');
  assert.equal(typeof info.driverInstalled, 'boolean');
  assert.equal(info.rcloneVersion, '1.76.0');
  assert.ok(fs.existsSync(info.stagingPath), 'staging directory exists');
  assert.equal(path.dirname(info.configPath), path.join(dataDir, 'mount'));
  assert.equal(path.dirname(info.logFile), path.join(dataDir, 'mount'));
  assert.match(info.configPath, /rclone\.conf$/);
});

test('status() returns the DriveStatus contract with sane initial values', async () => {
  const status = manager.status();
  assert.equal(status.mounted, false);
  assert.equal(status.letter, null);
  assert.equal(status.mode, 'unmounted');
  assert.equal(typeof status.driverInstalled, 'boolean');
  assert.equal(status.ready, true);
  assert.equal(status.busy, false);
  assert.equal(status.errorCode, null);
  assert.equal(status.stagingPath, path.join(dataDir, 'mount', 'staging'));
  assert.ok(fs.existsSync(status.stagingPath), 'staging path is a real directory');
  for (const key of ['mounted', 'letter', 'mode', 'driverInstalled', 'driverVersion', 'ready', 'busy', 'errorCode', 'stagingPath']) {
    assert.ok(key in status, `status has ${key}`);
  }
});

test('dispose() stops the WebDAV server and clears the mount URL', async () => {
  assert.ok(manager.getMountUrl());
  await manager.dispose();
  assert.equal(manager.getMountUrl(), null);
  assert.equal(manager.status().ready, false);
  assert.equal(manager.status().mounted, false);
  manager = null;
});

test('init() is idempotent and keeps the same server', async () => {
  const first = await manager.init();
  const second = await manager.init();
  assert.equal(first.port, second.port);
});

test('status change and log hooks fire during operations', async () => {
  const before = events.length;
  await manager.mount('1:');
  assert.ok(events.length > before, 'onStatusChange fired');
  const last = events[events.length - 1];
  assert.equal(last.errorCode, 'E_INVALID_LETTER');
  assert.ok(events.some((status) => status.busy === true), 'busy=true was reported');
  assert.ok(logEvents.length > 0, 'onLog fired');
});

// --------------------------------------------------------------------------
// Validation errors
// --------------------------------------------------------------------------

test('mount() rejects invalid drive letters with E_INVALID_LETTER', async () => {
  for (const invalid of ['', '1', 'AB', 'C:\\', 'ss:', '!']) {
    const status = await manager.mount(invalid);
    assert.equal(status.mounted, false);
    assert.equal(status.errorCode, 'E_INVALID_LETTER', `invalid letter ${JSON.stringify(invalid)}`);
  }
});

test('mount() refuses the system drive with E_LETTER_IN_USE', async () => {
  const status = await manager.mount(process.env.SystemDrive ?? 'C:');
  assert.equal(status.errorCode, 'E_LETTER_IN_USE');
  assert.equal(status.mounted, false);
});

test('mount() returns E_DRIVER_MISSING when the driver is not detected', async () => {
  // Inject a "driver not installed" probe so this gate is deterministic on
  // machines where WinFsp really is installed (1.0.1 regression gate).
  await manager.dispose();
  manager = makeManager({
    driverInfo: { installed: false, version: null, installDir: null, dllPath: null, source: null },
  });
  await manager.init();
  const status = await manager.mount(freeLetter());
  assert.equal(status.mounted, false);
  assert.equal(status.errorCode, 'E_DRIVER_MISSING');
  assert.equal(status.letter, null);
  assert.ok(manager.getMountUrl(), 'server keeps running after a validation failure');
  assert.equal(fs.existsSync(path.join(dataDir, 'mount', 'rclone.conf')), false, 'no config written for a refused mount');
});

// --------------------------------------------------------------------------
// Full mount path: a real WinFsp drive letter when the driver is installed,
// otherwise the structured early-failure path (driver absent -> rclone exits).
// --------------------------------------------------------------------------

test('mount() drives a real WinFsp letter end-to-end when installed (early failure otherwise)', async () => {
  const info = await mount.detectWinFsp();

  if (!info.installed) {
    await manager.dispose();
    manager = makeManager({ skipDriverCheck: true });
    await manager.init();
    const letter = freeLetter();
    const urlBefore = manager.getMountUrl();
    const status = await manager.mount(letter, { stagingMaxBytes: 512 * 1024 * 1024 });

    assert.equal(status.mounted, false);
    assert.equal(status.letter, null);
    assert.equal(status.mode, 'unmounted');
    assert.ok(
      ['E_DRIVER_MISSING', 'E_MOUNT_FAILED', 'E_MOUNT_TIMEOUT'].includes(status.errorCode),
      `unexpected errorCode ${status.errorCode}`,
    );
    assert.equal(fs.existsSync(`${letter}\\`), false, 'no drive letter was created');
    assert.notEqual(manager.getMountUrl(), urlBefore, 'the capability token was rotated before spawning rclone');
    assert.equal(fs.existsSync(path.join(dataDir, 'mount', 'rclone.log')), true, 'rclone log captured for diagnostics');
    assert.match(
      fs.readFileSync(path.join(dataDir, 'mount', 'rclone.log'), 'utf8'),
      /winfsp|cannot find|mount failed/i,
      'rclone log contains the underlying mount failure',
    );
    for (const line of logger.lines) {
      const token = new URL(manager.getMountUrl()).pathname.split('/').filter(Boolean)[0];
      assert.ok(!line.includes(token), `log leaked the capability token: ${line}`);
    }
    return;
  }

  // A real drive letter is created: exercise read, write, read-back and unmount.
  // IMPORTANT: only async fs calls are safe here. The WebDAV server runs in this
  // same process, so a synchronous call on the mounted drive would block the
  // event loop and deadlock rclone's FUSE request.
  const letter = freeLetter();
  let mounted = false;
  try {
    const status = await manager.mount(letter, { stagingMaxBytes: 256 * 1024 * 1024 });
    assert.equal(status.mounted, true, `real mount failed with errorCode ${status.errorCode}`);
    mounted = true;
    assert.equal(status.mode, 'winfsp');
    assert.equal(status.letter, letter);
    assert.equal(status.driverInstalled, true);
    assert.equal(status.driverVersion, info.version, 'status reports the detected driver version');
    assert.equal(status.errorCode, null);
    assert.equal(status.busy, false);
    assert.ok(manager.getMountUrl(), 'server still running while mounted');

    const listing = await fs.promises.readdir(`${letter}\\`);
    assert.deepEqual(listing.sort(), ['readme.txt'], 'WinFsp exposes the provider root listing');
    assert.equal(await fs.promises.readFile(`${letter}\\readme.txt`, 'utf8'), 'hello from the provider');
    await fs.promises.writeFile(`${letter}\\written.txt`, 'written through WinFsp');
    assert.equal(await fs.promises.readFile(`${letter}\\written.txt`, 'utf8'), 'written through WinFsp');

    const token = new URL(manager.getMountUrl()).pathname.split('/').filter(Boolean)[0];
    for (const line of logger.lines) {
      assert.ok(!line.includes(token), `log leaked the capability token: ${line}`);
    }
  } finally {
    if (mounted) {
      const unmounted = await manager.unmount();
      assert.equal(unmounted.mounted, false);
      assert.equal(unmounted.mode, 'unmounted');
      assert.equal(unmounted.letter, null);
      assert.equal(unmounted.errorCode, null);
    }
  }
  assert.equal(fs.existsSync(`${letter}\\`), false, 'drive letter disappeared after unmount');
});

// --------------------------------------------------------------------------
// Unmount / install wrappers
// --------------------------------------------------------------------------

test('unmount() when nothing is mounted is a harmless no-op', async () => {
  const status = await manager.unmount();
  assert.equal(status.mounted, false);
  assert.equal(status.mode, 'unmounted');
  assert.equal(status.errorCode, null);
  assert.equal(status.stagingPath, path.join(dataDir, 'mount', 'staging'));
});

test('installDriver() on an already installed driver does not launch anything', async () => {
  await manager.dispose();
  manager = makeManager({
    driverInfo: {
      installed: true,
      version: '2.2.26323',
      installDir: 'C:\\Program Files (x86)\\WinFsp',
      dllPath: null,
      source: 'registry',
    },
  });
  await manager.init();
  const result = await manager.installDriver();
  assert.deepEqual(result, { result: 'already_installed', errorCode: null, driverVersion: '2.2.26323' });
});
