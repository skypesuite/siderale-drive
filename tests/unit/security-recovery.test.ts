// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SecurityService } from '../../src/main/engine/security';
import { parseRecoveryFile } from '../../src/main/engine/crypto';

const PASSPHRASE = 'correct horse battery staple';
const LEGACY_NAME = 'SideraleDrive-RecoveryKey.json';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-security-'));
  tempDirs.push(dir);
  return dir;
}

test.after(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function makeService(dataDir: string): { service: SecurityService; logs: string[] } {
  const logs: string[] = [];
  const logger = {
    info: (_scope: string, msg: string) => logs.push(`info:${msg}`),
    warn: (_scope: string, msg: string) => logs.push(`warn:${msg}`),
  };
  let enabled = false;
  const service = new SecurityService(dataDir, logger, () => enabled, (value) => {
    enabled = value;
  });
  return { service, logs };
}

function readRecovery(target: string) {
  const parsed = parseRecoveryFile(JSON.parse(fs.readFileSync(target, 'utf8')));
  assert.ok(parsed, 'exported file must be a valid Siderale Drive recovery file');
  return parsed;
}

test('exportRecoveryTo writes the recovery JSON exactly to the chosen path (never the data dir)', () => {
  const dataDir = makeTempDir();
  const { service } = makeService(dataDir);
  service.create(PASSPHRASE);

  assert.throws(() => service.exportRecoveryTo('   '), /E_INVALID_TARGET_PATH/);

  const outside = makeTempDir();
  const target = path.join(outside, 'nested', 'dir', 'siderale-recovery.json');
  const result = service.exportRecoveryTo(target);

  assert.equal(result.path, path.resolve(target));
  assert.equal(result.replacedOldFile, false);
  assert.ok(fs.existsSync(target));
  assert.equal(path.dirname(path.resolve(target)), path.dirname(target));

  // Correct format and the same key material the vault holds in memory.
  const parsed = readRecovery(target);
  assert.deepEqual(parsed.key, service.getKey());
  assert.equal(parsed.descriptor.fingerprint, service.fingerprint());

  // Nothing was written to the app data dir for the recovery key.
  assert.equal(fs.existsSync(path.join(dataDir, LEGACY_NAME)), false);
  assert.deepEqual(
    fs.readdirSync(dataDir).filter((name) => name !== 'vault.json'),
    [],
    'exportRecoveryTo must not create recovery files in the data dir',
  );

  // Permissions: 0600 on POSIX; a regular file on Windows (ACLs, not POSIX bits).
  const stat = fs.statSync(target);
  assert.ok(stat.isFile());
  if (process.platform !== 'win32') assert.equal(stat.mode & 0o777, 0o600);

  // The exported file is self-contained: another vault can import it.
  const otherDataDir = makeTempDir();
  const other = makeService(otherDataDir).service;
  assert.equal(other.hasVault, false);
  other.importRecovery(target);
  assert.equal(other.hasVault, true);
  assert.deepEqual(other.getKey(), parsed.key);
});

test('exportRecoveryTo reports a legacy file in the data dir without deleting it', () => {
  const dataDir = makeTempDir();
  const { service } = makeService(dataDir);
  service.create(PASSPHRASE);

  const legacy = service.legacyRecoveryPath();
  assert.equal(legacy, path.join(dataDir, LEGACY_NAME));
  fs.writeFileSync(legacy, '{"legacy":true,"note":"old 1.0.x export"}', 'utf8');

  const outside = makeTempDir();
  const target = path.join(outside, 'recovery-new.json');
  const result = service.exportRecoveryTo(target);

  assert.equal(result.replacedOldFile, true);
  assert.equal(fs.existsSync(target), true);
  // The old file is the caller's decision: it must not be deleted silently.
  assert.equal(fs.existsSync(legacy), true);
  assert.equal(fs.readFileSync(legacy, 'utf8'), '{"legacy":true,"note":"old 1.0.x export"}');
});

test('recovery export requires the passphrase when the vault is locked', () => {
  const dataDir = makeTempDir();
  const { service } = makeService(dataDir);

  // No vault at all.
  assert.throws(() => service.exportRecoveryTo(path.join(makeTempDir(), 'x.json')), /E_VAULT_MISSING/);

  service.create(PASSPHRASE);
  service.lock();
  assert.equal(service.getKey(), null);

  const target = path.join(makeTempDir(), 'recovery.json');
  assert.throws(() => service.exportRecoveryTo(target), /E_VAULT_LOCKED/);
  assert.throws(() => service.exportRecoveryTo(target, 'wrong-passphrase'), /E_PASSPHRASE_WRONG/);
  assert.equal(fs.existsSync(target), false, 'no file must be written on a failed export');

  const result = service.exportRecoveryTo(target, PASSPHRASE);
  assert.equal(result.path, path.resolve(target));
  assert.ok(service.getKey(), 'a successful passphrase export unlocks the vault key in memory');
  readRecovery(target);
});

test('legacy recovery file can be detected, moved and deleted explicitly', () => {
  const dataDir = makeTempDir();
  const { service } = makeService(dataDir);

  assert.equal(service.hasLegacyRecovery(), false);
  assert.equal(service.moveLegacyRecoveryTo(path.join(makeTempDir(), 'nothing.json')), false);
  assert.equal(service.deleteLegacyRecovery(), false);

  const legacy = service.legacyRecoveryPath();
  fs.writeFileSync(legacy, '{"legacy":1}', 'utf8');
  assert.equal(service.hasLegacyRecovery(), true);

  const moveTarget = path.join(makeTempDir(), 'moved', 'recovery.json');
  assert.equal(service.moveLegacyRecoveryTo(moveTarget), true);
  assert.equal(service.hasLegacyRecovery(), false);
  assert.equal(fs.readFileSync(moveTarget, 'utf8'), '{"legacy":1}');
  if (process.platform !== 'win32') assert.equal(fs.statSync(moveTarget).mode & 0o777, 0o600);

  fs.writeFileSync(legacy, '{"legacy":2}', 'utf8');
  assert.equal(service.deleteLegacyRecovery(), true);
  assert.equal(fs.existsSync(legacy), false);
  assert.equal(service.hasLegacyRecovery(), false);
});

test('legacy exportRecovery stays backward compatible and writes the data-dir file', () => {
  const dataDir = makeTempDir();
  const { service } = makeService(dataDir);
  service.create(PASSPHRASE);

  const file = service.exportRecovery();
  assert.equal(file, path.join(dataDir, LEGACY_NAME));
  assert.equal(fs.existsSync(file), true);
  readRecovery(file);
  assert.equal(service.hasLegacyRecovery(), true);
});
