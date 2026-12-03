// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Tests for the sync.check() feedback mapping (merged / unchanged / offline).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySyncCheckResult } from '../../src/renderer/lib/sync-check';

test('merged result selects the success feedback with its generation', () => {
  assert.deepEqual(classifySyncCheckResult({ merged: true, generation: 7, online: true }), {
    kind: 'merged',
    generation: 7,
  });
});

test('unchanged result selects the informational feedback', () => {
  assert.deepEqual(classifySyncCheckResult({ merged: false, generation: 3, online: true }), {
    kind: 'unchanged',
    generation: 3,
  });
});

test('offline result wins over merged and selects the E_NOT_AUTHENTICATED warning', () => {
  assert.deepEqual(classifySyncCheckResult({ merged: true, generation: 9, online: false }), {
    kind: 'offline',
  });
  assert.deepEqual(classifySyncCheckResult({ merged: false, generation: 9, online: false }), {
    kind: 'offline',
  });
});
