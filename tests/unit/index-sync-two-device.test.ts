// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { IndexStore } from '../../src/main/engine/index-store';
import { IndexSync } from '../../src/main/engine/index-sync';
import { MockRemoteStore } from '../../src/main/engine/mock-remote';
import type { RemoteStore } from '../../src/main/engine/remote';

const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

interface Device {
  dir: string;
  index: IndexStore;
  sync: IndexSync;
  merges: number;
}

function makeDevice(root: string, name: string, remote: RemoteStore, channelId: string): Device {
  const dir = path.join(root, name);
  const index = new IndexStore(dir);
  index.setDriveChannelId(channelId);
  index.save();
  const device: Device = { dir, index, sync: null as unknown as IndexSync, merges: 0 };
  device.sync = new IndexSync({
    index,
    remote,
    dataDir: dir,
    logger,
    isOnline: () => true,
    encryptionKey: () => null,
    encryptionEnabled: () => false,
    onMerged: () => {
      device.merges += 1;
    },
  });
  return device;
}

function readyFile(index: IndexStore, parentId: string, name: string, size: number): string {
  const node = index.upsertFile(parentId, name, size, `/tmp/stub-${name}`, false);
  index.updateFile(node.id, { status: 'ready', stagingPath: null, sha256: `${name}-sha` });
  return node.id;
}

function activeNames(index: IndexStore): string[] {
  return index
    .allNodes()
    .filter((node) => !node.deleted)
    .map((node) => node.name)
    .sort();
}

function activeSignature(index: IndexStore): string {
  return index
    .allNodes()
    .filter((node) => !node.deleted)
    .map((node) => `${node.name}|${node.type}|${node.size}`)
    .sort()
    .join('\n');
}

function makeTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-index-sync-'));
}

test('two devices propagate create/rename/delete/edit and converge without losing work', async () => {
  const root = makeTempRoot();
  const remote = new MockRemoteStore(root);
  const channel = await remote.ensureDriveChannel('Siderale Drive');
  const a = makeDevice(root, 'A', remote, channel.id);
  const b = makeDevice(root, 'B', remote, channel.id);

  // A creates a folder and four files, pushes generation 1.
  const docs = a.index.createFolder('root', 'Docs');
  readyFile(a.index, docs.id, 'a.txt', 100);
  const bFile = readyFile(a.index, docs.id, 'b.txt', 100);
  readyFile(a.index, docs.id, 'c.txt', 100);
  readyFile(a.index, docs.id, 'd.txt', 100);
  a.index.save();
  await a.sync.push(true);
  assert.equal(a.index.generation, 1);
  assert.equal((await remote.listIndexMessages(channel.id)).length, 1);

  // B pulls generation 1 and sees the whole tree.
  assert.equal(await b.sync.pull(), true);
  assert.equal(b.merges, 1);
  assert.equal(b.index.generation, 1);
  assert.ok(b.index.resolve('/Docs/a.txt'));
  assert.ok(b.index.resolve('/Docs/d.txt'));

  // B renames a.txt, deletes c.txt and creates e.txt while A edits b.txt.
  b.index.rename(b.index.resolve('/Docs/a.txt')!.id, 'a-renamed.txt');
  b.index.remove(b.index.resolve('/Docs/c.txt')!.id);
  readyFile(b.index, b.index.resolve('/Docs')!.id, 'e.txt', 50);
  b.index.save();
  await b.sync.push(true);
  assert.equal(b.index.generation, 2);

  a.index.updateFile(bFile, { size: 200, sha256: 'b-edited', mtime: Date.now() + 1000 });
  a.index.save();

  // A pulls B's generation 2: B's rename/delete/create are merged, A's edit survives.
  assert.equal(await a.sync.pull(), true);
  assert.equal(a.index.generation, 2);
  assert.equal(a.index.resolve('/Docs/a-renamed.txt')?.name, 'a-renamed.txt');
  assert.equal(a.index.resolve('/Docs/a.txt'), null);
  assert.equal(a.index.resolve('/Docs/c.txt'), null);
  assert.ok(a.index.resolve('/Docs/e.txt'));
  assert.equal(a.index.resolve('/Docs/b.txt')?.size, 200, 'A local edit must not be lost');

  // A pushes generation 3 with the merged state; B pulls it and converges.
  await a.sync.push(true);
  assert.equal(a.index.generation, 3);
  assert.equal(await b.sync.pull(), true);
  assert.equal(b.index.generation, 3);
  assert.equal(b.index.resolve('/Docs/b.txt')?.size, 200, 'B must receive A edit');
  assert.equal(activeSignature(a.index), activeSignature(b.index), 'both devices must converge');
  assert.deepEqual(activeNames(a.index), ['Docs', 'a-renamed.txt', 'b.txt', 'd.txt', 'e.txt']);

  // Generation increases on every push and only the latest three indexes remain.
  await a.sync.push(true); // 4
  await a.sync.push(true); // 5
  assert.equal(a.index.generation, 5);
  const retained = await remote.listIndexMessages(channel.id);
  assert.equal(retained.length, 3, `expected latest 3 generations, got ${retained.map((m) => m.generation).join(',')}`);
  assert.deepEqual(
    retained.map((entry) => entry.generation),
    [5, 4, 3],
  );
  fs.rmSync(root, { recursive: true, force: true });
});

test('simultaneous same-name creations keep both files with a conflict rename', async () => {
  const root = makeTempRoot();
  const remote = new MockRemoteStore(root);
  const channel = await remote.ensureDriveChannel('Siderale Drive');
  const c = makeDevice(root, 'C', remote, channel.id);
  const d = makeDevice(root, 'D', remote, channel.id);

  // Both devices independently create a root file with the same name.
  const cFile = readyFile(c.index, 'root', 'same.txt', 10);
  const dFile = readyFile(d.index, 'root', 'same.txt', 20);
  // Make C's node strictly newer so the conflict winner is deterministic.
  c.index.updateFile(cFile, { size: 10, mtime: Date.now() + 1000 });
  c.index.save();
  d.index.save();
  await c.sync.push(true); // generation 1
  await d.sync.push(true); // generation 1 (concurrent push)
  assert.equal(c.index.generation, 1);
  assert.equal(d.index.generation, 1);
  const remoteMessages = await remote.listIndexMessages(channel.id);
  assert.equal(remoteMessages.length, 2, 'both concurrent pushes kept on the remote');

  // Merge both payloads explicitly (the real 60 s pull only takes strictly
  // newer generations; equal-generation concurrent pushes are resolved when the
  // next generation is pulled).
  const decode = async (messageId: number, size: number): Promise<ReturnType<typeof IndexStore.decodeRemote>> => {
    const data = await remote.downloadIndexMessage({ channelId: channel.id, messageId, size });
    return IndexStore.decodeRemote(zlib.gunzipSync(data));
  };
  const fromC = remoteMessages.find((message) => message.deviceId === c.index.deviceId);
  const fromD = remoteMessages.find((message) => message.deviceId === d.index.deviceId);
  assert.ok(fromC && fromD);
  const cPayload = await decode(fromC!.messageId, fromC!.size);
  const dPayload = await decode(fromD!.messageId, fromD!.size);
  assert.ok(cPayload && dPayload);
  d.index.mergeRemote(cPayload!);
  c.index.mergeRemote(dPayload!);

  // Both copies are kept: one keeps the original name, the other is renamed.
  assert.deepEqual(activeNames(c.index), activeNames(d.index), 'conflict resolution must converge');
  const names = activeNames(c.index);
  assert.equal(names.length, 2, names.join(','));
  assert.ok(names.some((name) => name.includes('conflitto')), names.join(','));
  const sizes = c.index
    .allNodes()
    .filter((node) => !node.deleted && node.type === 'file')
    .map((node) => node.size)
    .sort((left, right) => left - right);
  assert.deepEqual(sizes, [10, 20], 'both file contents survive');

  // D pushes the merged state as generation 2; C pulls and gets the same tree.
  d.index.save();
  await d.sync.push(true);
  assert.equal(d.index.generation, 2);
  c.index.save();
  await c.sync.pull();
  assert.equal(c.index.generation, 2, 'C must adopt the newer remote generation');
  assert.equal(activeSignature(c.index), activeSignature(d.index));
  assert.equal(activeNames(c.index).length, 2);
  void dFile;
  fs.rmSync(root, { recursive: true, force: true });
});
