// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVault, decryptPayload, deriveKey, encryptPayload, exportRecoveryFile, parseRecoveryFile, verifyVault } from '../../src/main/engine/crypto';

test('scrypt derivation is deterministic for the same salt', () => {
  const salt = Buffer.alloc(16, 7);
  const a = deriveKey('passphrase-test-123', salt);
  const b = deriveKey('passphrase-test-123', salt);
  assert.equal(a.length, 32);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, deriveKey('other-passphrase', salt));
});

test('AES-256-GCM round trip and AAD binding', () => {
  const key = Buffer.alloc(32, 1);
  const plain = Buffer.from('Siderale Drive payload '.repeat(100));
  const payload = encryptPayload(plain, key, 'aad-1');
  assert.equal(payload.subarray(0, 4).toString(), 'SDR1');
  assert.deepEqual(decryptPayload(payload, key, 'aad-1'), plain);
  assert.throws(() => decryptPayload(payload, key, 'aad-2'));
  const tampered = Buffer.from(payload);
  tampered.writeUInt8(tampered.readUInt8(tampered.length - 1) ^ 0xff, tampered.length - 1);
  assert.throws(() => decryptPayload(tampered, key, 'aad-1'));
});

test('vault verification rejects wrong passphrase', () => {
  const { descriptor, key } = createVault('correct horse battery staple');
  assert.equal(verifyVault('wrong passphrase', descriptor), null);
  const recovered = verifyVault('correct horse battery staple', descriptor);
  assert.ok(recovered);
  assert.deepEqual(recovered, key);
});

test('recovery file restores the key and detects corruption', () => {
  const { descriptor, key } = createVault('recovery-passphrase');
  const recovery = exportRecoveryFile(descriptor, key);
  const parsed = parseRecoveryFile(JSON.parse(JSON.stringify(recovery)));
  assert.ok(parsed);
  assert.ok(parsed);
  assert.deepEqual(parsed!.key, key);
  assert.equal(parsed.descriptor.fingerprint, descriptor.fingerprint);
  const broken = JSON.parse(JSON.stringify(recovery)) as { key: string };
  broken.key = Buffer.alloc(32, 9).toString('base64');
  assert.equal(parseRecoveryFile(broken), null);
});
