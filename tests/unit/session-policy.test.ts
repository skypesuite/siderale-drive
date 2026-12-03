// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifySessionFile,
  decodePlaintextSession,
  encodePlaintextSession,
  plaintextSessionAllowed,
} from '../../src/main/engine/session-policy';

test('test bundle is compiled with the plaintext fallback define enabled', () => {
  // scripts/test.mjs defines __SIDERALE_ALLOW_PLAINTEXT__ = true for every test
  // bundle, so the vault fallback can be exercised without Electron/DPAPI.
  assert.equal(plaintextSessionAllowed(), true);
});

test('the plaintext fallback is a compile-time define, not a runtime/env switch', () => {
  // The production build must not ship an environment-variable escape hatch.
  // Guard the source so the removed runtime flag cannot be reintroduced. Comments
  // are stripped first: the docblock may explain the removed env var, but the
  // executable code must never reference it (esbuild strips comments from the
  // bundle anyway).
  const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const rel of ['src/main/engine/session-policy.ts', 'src/main/engine/session-vault.ts']) {
    const source = stripComments(fs.readFileSync(path.join(process.cwd(), rel), 'utf8'));
    assert.equal(
      source.includes('SIDERALE_ALLOW_PLAINTEXT_SESSION'),
      false,
      `${rel} must not reference the removed SIDERALE_ALLOW_PLAINTEXT_SESSION env var in code`,
    );
    assert.equal(
      /process\.env[\s\S]{0,160}PLAINTEXT/.test(source),
      false,
      `${rel} must not read a plaintext switch from process.env`,
    );
    assert.equal(
      source.includes('__SIDERALE_ALLOW_PLAINTEXT__'),
      true,
      `${rel} must use the compile-time __SIDERALE_ALLOW_PLAINTEXT__ define`,
    );
  }
});

test('session file classification distinguishes missing, plaintext and encrypted', () => {
  assert.equal(classifySessionFile(null), 'missing');
  assert.equal(classifySessionFile(Buffer.alloc(0)), 'missing');
  assert.equal(classifySessionFile(encodePlaintextSession('session-string')), 'plaintext');
  assert.equal(classifySessionFile(Buffer.from([1, 2, 3, 4])), 'encrypted');
  assert.equal(classifySessionFile(Buffer.from('PLAINISH', 'utf8')), 'plaintext');
  assert.equal(classifySessionFile(Buffer.from('PLAI', 'utf8')), 'encrypted');
});

test('plaintext payloads round-trip with the marker', () => {
  const session = '1BVtsOK4Bu-session-data';
  const payload = encodePlaintextSession(session);
  assert.equal(payload.subarray(0, 5).toString('utf8'), 'PLAIN');
  assert.equal(classifySessionFile(payload), 'plaintext');
  assert.equal(decodePlaintextSession(payload), session);
});
