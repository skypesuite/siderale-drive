// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DpapiSessionVault, type SafeStorageLike } from '../../src/main/engine/session-vault';
import { PLAINTEXT_SESSION_MARKER, classifySessionFile } from '../../src/main/engine/session-policy';

/** Simulates an environment where Windows DPAPI is not available (CI/automation). */
const noDpapi: SafeStorageLike = {
  isEncryptionAvailable: () => false,
  encryptString: () => {
    throw new Error('encryptString must not be called when DPAPI is unavailable');
  },
  decryptString: () => {
    throw new Error('decryptString must not be called when DPAPI is unavailable');
  },
};

/** Deterministic fake of Electron safeStorage (DPAPI available). */
const fakeDpapi: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plainText: string) => Buffer.concat([Buffer.from('DPAPI:', 'utf8'), Buffer.from(plainText, 'utf8')]),
  decryptString: (encrypted: Buffer) => encrypted.subarray('DPAPI:'.length).toString('utf8'),
};

interface CapturedLogs {
  warn: string[];
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-session-'));
}

test('test bundle: plaintext session fallback round-trips when DPAPI is unavailable', async () => {
  const dir = makeTempDir();
  try {
    const logs: CapturedLogs = { warn: [] };
    const logger = {
      warn: (_scope: string, msg: string) => logs.warn.push(msg),
      info: () => undefined,
    };
    const vault = new DpapiSessionVault(dir, logger, noDpapi);
    const session = '1BVtsOK4Bu-test-session-string';

    await vault.save(session);

    const file = path.join(dir, 'session.bin');
    const raw = fs.readFileSync(file);
    assert.equal(classifySessionFile(raw), 'plaintext');
    assert.equal(raw.subarray(0, PLAINTEXT_SESSION_MARKER.length).toString('utf8'), PLAINTEXT_SESSION_MARKER);
    assert.equal(raw.subarray(PLAINTEXT_SESSION_MARKER.length).toString('utf8'), session);
    assert.ok(
      logs.warn.some((msg) => msg.includes('PLAIN')),
      'the test-only fallback should log a warning',
    );

    const loaded = await vault.load();
    assert.equal(loaded, session);

    await vault.clear();
    assert.equal(fs.existsSync(file), false);
    assert.equal(await vault.load(), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DPAPI path is used when available: the session file is encrypted, not PLAIN', async () => {
  const dir = makeTempDir();
  try {
    const logs: CapturedLogs = { warn: [] };
    const logger = {
      warn: (_scope: string, msg: string) => logs.warn.push(msg),
      info: () => undefined,
    };
    const vault = new DpapiSessionVault(dir, logger, fakeDpapi);
    const session = '1BVtsOK4Bu-encrypted-session';

    await vault.save(session);
    const raw = fs.readFileSync(path.join(dir, 'session.bin'));
    assert.equal(classifySessionFile(raw), 'encrypted');
    assert.equal(raw.subarray(0, PLAINTEXT_SESSION_MARKER.length).toString('utf8') === PLAINTEXT_SESSION_MARKER, false);

    assert.equal(await vault.load(), session);
    assert.equal(await vault.load(), session);
    // No plaintext fallback warning on the normal DPAPI path.
    assert.equal(
      logs.warn.some((msg) => msg.includes('PLAIN')),
      false,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('empty saves are ignored and a missing file loads as null', async () => {
  const dir = makeTempDir();
  try {
    const vault = new DpapiSessionVault(dir, undefined, fakeDpapi);
    await vault.save('');
    assert.equal(fs.existsSync(path.join(dir, 'session.bin')), false);
    assert.equal(await vault.load(), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
