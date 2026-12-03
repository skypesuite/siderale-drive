// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { IndexStore } from '../../src/main/engine/index-store';
import type { RemoteChannel, RemoteStore } from '../../src/main/engine/remote';
import { ensureDriveChannel } from '../../src/main/engine/transfers';
import type { Settings } from '../../src/shared/types';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'siderale-channel-'));
}

test('drive channel access hash is persisted and used to recover after a new login', async () => {
  const dir = tmpDir();
  const index = new IndexStore(dir);
  const settings = { channelTitle: 'Siderale Drive' } as Settings;
  const registered: Array<[string, string]> = [];
  const channel: RemoteChannel = { id: '-100777', title: 'Siderale Drive', accessHash: '987654321' };

  const remote = {
    ensureDriveChannel: async () => channel,
    registerChannelAccess: (id: string, hash: string) => registered.push([id, hash]),
    resolveRemoteChannel: async () => true,
    listChannels: async () => [],
  } as unknown as RemoteStore;

  assert.equal(await ensureDriveChannel(index, remote, settings), channel.id);
  assert.equal(index.driveChannelAccessHash, channel.accessHash);

  // Simulate a new login: a fresh store instance re-registers the persisted hash
  // before resolving the channel, so the stale dialog list is not needed.
  const revived = new IndexStore(dir);
  const revivedRemote = {
    ensureDriveChannel: async () => {
      throw new Error('should not create a channel when the access hash resolves');
    },
    registerChannelAccess: (id: string, hash: string) => registered.push([id, hash]),
    resolveRemoteChannel: async (id: string) => id === channel.id,
    listChannels: async () => [],
  } as unknown as RemoteStore;
  assert.equal(await ensureDriveChannel(revived, revivedRemote, settings), channel.id);
  assert.deepEqual(registered.at(-1), [channel.id, channel.accessHash]);

  // If the channel cannot be resolved and is not listed, a replacement is
  // created and its id/hash replace the stale ones.
  const replacement: RemoteChannel = { id: '-100888', title: 'Siderale Drive', accessHash: '123456789' };
  const lost = new IndexStore(tmpDir());
  const lostRemote = {
    ensureDriveChannel: async () => replacement,
    registerChannelAccess: () => undefined,
    resolveRemoteChannel: async () => false,
    listChannels: async () => [],
  } as unknown as RemoteStore;
  assert.equal(await ensureDriveChannel(lost, lostRemote, settings), replacement.id);
  assert.equal(lost.driveChannelAccessHash, replacement.accessHash);
  fs.rmSync(dir, { recursive: true, force: true });
});
