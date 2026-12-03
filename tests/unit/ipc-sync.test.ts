// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import { IPC } from '../../src/shared/ipc';

test('sync:check IPC channel is part of the shared contract', () => {
  assert.equal(IPC.syncCheck, 'sync:check');
  assert.equal(IPC.syncState, 'sync:state');
  assert.equal(IPC.syncRescan, 'sync:rescan');
  // The preload bridge exposes sync.check(...) backed by this channel; the
  // backend return type is SyncCheckResult (checked by TypeScript).
  const channels = Object.values(IPC);
  assert.equal(new Set(channels).size, channels.length, 'IPC channel names must be unique');
});
