// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IndexStore, type SerializedIndex } from '../../src/main/engine/index-store';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-index-'));
}

test('folders, files and path resolution', () => {
  const dir = tmpDir();
  const index = new IndexStore(dir);
  const foto = index.createFolder('root', 'Foto');
  assert.equal(index.resolve('/Foto')?.id, foto.id);
  const file = index.upsertFile(foto.id, 'estate.jpg', 1234, '/tmp/x.part', false);
  assert.equal(index.resolve('/Foto/estate.jpg')?.id, file.id);
  assert.equal(index.pathOf(file), '/Foto/estate.jpg');
  assert.equal(index.resolve('/Foto/manca.jpg'), null);
  assert.throws(() => index.resolve('/../etc'), /E_INVALID_PATH/);
  assert.deepEqual(index.stats(), { usedBytes: 1234, fileCount: 1, folderCount: 1 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('folders cannot be moved into themselves and removals are tombstones', () => {
  const dir = tmpDir();
  const index = new IndexStore(dir);
  const a = index.createFolder('root', 'A');
  const b = index.createFolder(a.id, 'B');
  assert.throws(() => index.move(a.id, b.id), /E_INVALID_PATH/);
  index.remove(a.id);
  assert.equal(index.resolve('/A'), null);
  assert.equal(index.get(b.id)?.deleted, true);
  assert.deepEqual(index.stats(), { usedBytes: 0, fileCount: 0, folderCount: 0 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('remote merge keeps the newer version by id', () => {
  const dir = tmpDir();
  const index = new IndexStore(dir);
  const folder = index.createFolder('root', 'Documenti');
  const file = index.upsertFile(folder.id, 'note.txt', 10, '/tmp/a.part', false);
  const remote = index.toRemote();
  const remoteFile = remote.nodes.find((n) => n.id === file.id)!;
  remoteFile.version = file.version + 10;
  remoteFile.size = 999;
  remote.meta.lamport = index.toRemote().meta.lamport + 20;
  const result = index.mergeRemote(remote as SerializedIndex);
  assert.equal(result.updated, 1);
  assert.equal(index.get(file.id)?.size, 999);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('name conflicts keep both files instead of deleting work', () => {
  const dir = tmpDir();
  const index = new IndexStore(dir);
  const folder = index.createFolder('root', 'Foto');
  const a = index.upsertFile(folder.id, 'stessa.jpg', 1, '/tmp/a.part', false);
  const remote: SerializedIndex = index.toRemote();
  const clone = JSON.parse(JSON.stringify(remote)) as SerializedIndex;
  const b = { ...clone.nodes.find((n) => n.id === a.id)! };
  b.id = 'remote-conflict-id';
  b.version = 5;
  b.mtime = Date.now();
  clone.nodes.push(b);
  index.mergeRemote(clone);
  const names = index.children(folder.id).map((n) => n.name);
  assert.equal(names.length, 2);
  assert.ok(names.some((n) => n.includes('conflitto')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('deleted node is not resurrected by a stale remote copy', () => {
  const dir = tmpDir();
  const index = new IndexStore(dir);
  const file = index.upsertFile('root', 'vecchio.txt', 5, '/tmp/a.part', false);
  const stale = index.toRemote();
  index.remove(file.id);
  const result = index.mergeRemote(stale);
  assert.equal(result.updated, 0);
  assert.equal(index.resolve('/vecchio.txt'), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
