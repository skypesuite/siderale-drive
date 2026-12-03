// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChunkCache } from '../../src/main/engine/cache';
import { createVault } from '../../src/main/engine/crypto';
import { IndexStore } from '../../src/main/engine/index-store';
import { MockRemoteStore } from '../../src/main/engine/mock-remote';
import { LocalDriveProvider } from '../../src/main/engine/provider';
import type { RemoteChunk, RemoteStore } from '../../src/main/engine/remote';
import { TransferManager } from '../../src/main/engine/transfers';
import type { Settings } from '../../src/shared/types';
import { DEFAULT_SETTINGS } from '../../src/main/services/settings';

const CHUNK = 64 * 1024;
const logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
};

interface Env {
  dir: string;
  index: IndexStore;
  remote: RemoteStore;
  cache: ChunkCache;
  provider: LocalDriveProvider;
  transfers: TransferManager;
  settings: Settings;
  setKey: (key: Buffer | null) => void;
  close: () => void;
}

function makeEnv(options?: { remote?: RemoteStore; encryption?: boolean }): Env {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-engine-'));
  const settings: Settings = { ...DEFAULT_SETTINGS, encryptionEnabled: Boolean(options?.encryption) };
  const index = new IndexStore(dir);
  const remote = options?.remote ?? new MockRemoteStore(dir);
  const cache = new ChunkCache(path.join(dir, 'cache'), () => 64 * 1024 * 1024);
  let key: Buffer | null = null;
  if (options?.encryption) key = createVault('test-passphrase-123').key;
  const transfers = new TransferManager({
    index,
    remote,
    dataDir: dir,
    chunkSize: CHUNK,
    logger,
    settings: () => settings,
    encryptionKey: () => key,
    onProgress: () => undefined,
    onToast: () => undefined,
    onStructureChanged: () => undefined,
  });
  const provider = new LocalDriveProvider({
    index,
    remote,
    cache,
    dataDir: dir,
    logger,
    hooks: {
      onMutation: () => undefined,
      onUploadNeeded: (id) => transfers.enqueue(id),
      onDeleteNeeded: (channelId, ids) => transfers.enqueueDeletion(channelId, ids),
      encryptionKey: () => key,
      settings: () => settings,
    },
  });
  return {
    dir,
    index,
    remote,
    cache,
    provider,
    transfers,
    settings,
    setKey: (k) => {
      key = k;
    },
    close: () => {
      transfers.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function waitReady(env: Env, nodeId: string, timeoutMs = 20_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const node = env.index.get(nodeId);
    if (node?.status === 'ready') return;
    if (node?.status === 'error') throw new Error(`upload failed: ${node.errorCode}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('timeout waiting for upload');
}

async function writeFile(env: Env, p: string, data: Buffer, opts?: { outOfOrder?: boolean }): Promise<string> {
  const parent = p.slice(0, p.lastIndexOf('/')) || '/';
  if (parent !== '/' && !env.index.resolve(parent)) await env.provider.mkdir(parent);
  const writer = await env.provider.beginWrite(p, data.length);
  if (opts?.outOfOrder && data.length > CHUNK) {
    await writer.write(CHUNK, data.subarray(CHUNK));
    await writer.write(0, data.subarray(0, CHUNK));
  } else {
    await writer.write(0, data);
  }
  await writer.finish();
  return env.index.resolve(p)!.id;
}

test('multi-chunk write, read, ranges, listing and delete', async () => {
  const env = makeEnv();
  env.transfers.start();
  const data = crypto.randomBytes(CHUNK * 3 + 1234);
  const nodeId = await writeFile(env, '/Cartella/file.bin', data, { outOfOrder: true });
  await waitReady(env, nodeId);
  const node = env.index.get(nodeId)!;
  assert.equal(node.size, data.length);
  assert.equal(node.chunks.length, 4);
  assert.equal(node.status, 'ready');
  assert.equal(node.sha256, crypto.createHash('sha256').update(data).digest('hex'));

  const handle = await env.provider.openRead('/Cartella/file.bin');
  const full = await handle.read(0, data.length);
  assert.equal(full.length, data.length);
  assert.equal(crypto.createHash('sha256').update(full).digest('hex'), node.sha256);
  const mid = await handle.read(CHUNK - 10, 100);
  assert.deepEqual(mid, data.subarray(CHUNK - 10, CHUNK + 90));
  const tail = await handle.read(data.length - 5, 100);
  assert.deepEqual(tail, data.subarray(data.length - 5));
  await handle.close();

  const entries = env.provider.listEntries('/Cartella');
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.name, 'file.bin');
  assert.equal(entries[0]!.chunks, 4);

  await env.provider.remove('/Cartella/file.bin');
  assert.equal(env.index.resolve('/Cartella/file.bin'), null);
  env.close();
});

test('encrypted chunks are stored as SDR1 payloads and read back transparently', async () => {
  const env = makeEnv({ encryption: true });
  env.transfers.start();
  const data = crypto.randomBytes(CHUNK + 777);
  const nodeId = await writeFile(env, '/segreto.bin', data);
  await waitReady(env, nodeId);
  const node = env.index.get(nodeId)!;
  assert.equal(node.encrypted, true);
  const channel = node.channelId!;
  const chunkFiles = fs.readdirSync(path.join(env.dir, 'mock-telegram', 'channels', channel.replace(/[^a-zA-Z0-9_-]/g, '_')));
  assert.ok(chunkFiles.length >= 2);
  for (const file of chunkFiles) {
    const bytes = fs.readFileSync(path.join(env.dir, 'mock-telegram', 'channels', channel.replace(/[^a-zA-Z0-9_-]/g, '_'), file));
    assert.equal(bytes.subarray(0, 4).toString(), 'SDR1');
  }
  const handle = await env.provider.openRead('/segreto.bin');
  const read = await handle.read(0, data.length);
  assert.deepEqual(read, data);
  await handle.close();
  env.close();
});

test('rename, move and recursive folder removal', async () => {
  const env = makeEnv();
  env.transfers.start();
  await env.provider.mkdir('/A');
  await env.provider.mkdir('/B');
  const nodeId = await writeFile(env, '/A/x.txt', Buffer.from('hello world'));
  await waitReady(env, nodeId);
  await env.provider.move('/A/x.txt', '/B/y.txt');
  assert.equal(env.index.resolve('/A/x.txt'), null);
  assert.ok(env.index.resolve('/B/y.txt'));
  await env.provider.removeTree('/B');
  assert.equal(env.index.resolve('/B'), null);
  env.close();
});

test('FLOOD_WAIT is retried before failing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-flood-'));
  const inner = new MockRemoteStore(dir);
  let failures = 2;
  const remote: RemoteStore = new Proxy(inner, {
    get(target, prop) {
      if (prop === 'uploadBuffer') {
        return async (...args: Parameters<MockRemoteStore['uploadBuffer']>) => {
          if (failures-- > 0) {
            const error = new Error('E_FLOOD_WAIT') as Error & { seconds?: number };
            error.seconds = 1;
            throw error;
          }
          return target.uploadBuffer(...args);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const env = makeEnv();
  env.close();
  const env2 = makeEnv({ remote });
  env2.transfers.start();
  const data = Buffer.alloc(1000, 5);
  const nodeId = await writeFile(env2, '/flood.bin', data);
  await waitReady(env2, nodeId, 30_000);
  const handle = await env2.provider.openRead('/flood.bin');
  assert.deepEqual(await handle.read(0, 1000), data);
  await handle.close();
  env2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('interrupted upload resumes from saved chunks after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-resume-'));
  const inner = new MockRemoteStore(dir);
  let uploadCalls = 0;
  let stall = true;
  const remote: RemoteStore = new Proxy(inner, {
    get(target, prop) {
      if (prop === 'uploadBuffer') {
        return async (...args: Parameters<MockRemoteStore['uploadBuffer']>) => {
          uploadCalls += 1;
          if (stall && uploadCalls === 2) {
            await new Promise<void>(() => undefined); // simulate a crash mid-upload
          }
          return target.uploadBuffer(...args);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const settings: Settings = { ...DEFAULT_SETTINGS };
  const index = new IndexStore(dir);
  const cache = new ChunkCache(path.join(dir, 'cache'), () => 32 * 1024 * 1024);
  const transfers = new TransferManager({
    index,
    remote,
    dataDir: dir,
    chunkSize: CHUNK,
    logger,
    settings: () => settings,
    encryptionKey: () => null,
    onProgress: () => undefined,
    onToast: () => undefined,
    onStructureChanged: () => undefined,
  });
  const provider = new LocalDriveProvider({
    index,
    remote,
    cache,
    dataDir: dir,
    logger,
    hooks: {
      onMutation: () => undefined,
      onUploadNeeded: (id) => transfers.enqueue(id),
      onDeleteNeeded: () => undefined,
      encryptionKey: () => null,
      settings: () => settings,
    },
  });
  transfers.start();
  const data = crypto.randomBytes(CHUNK * 2 + 500);
  await provider.mkdir('/CartellaResume');
  const writer = await provider.beginWrite('/CartellaResume/resume.bin', data.length);
  await writer.write(0, data);
  await writer.finish();
  const nodeId = index.resolve('/CartellaResume/resume.bin')!.id;
  // Wait until the first chunk is persisted, then simulate a crash.
  for (let i = 0; i < 100; i++) {
    if ((index.get(nodeId)?.chunks.length ?? 0) >= 1) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  transfers.stop();
  const chunksBefore = index.get(nodeId)!.chunks.map((c) => c.messageId);
  assert.ok(chunksBefore.length >= 1, 'at least one chunk must be saved');

  stall = false;
  const remote2 = inner;
  const transfers2 = new TransferManager({
    index,
    remote: remote2,
    dataDir: dir,
    chunkSize: CHUNK,
    logger,
    settings: () => settings,
    encryptionKey: () => null,
    onProgress: () => undefined,
    onToast: () => undefined,
    onStructureChanged: () => undefined,
  });
  const provider2 = new LocalDriveProvider({
    index,
    remote: remote2,
    cache,
    dataDir: dir,
    logger,
    hooks: {
      onMutation: () => undefined,
      onUploadNeeded: (id) => transfers2.enqueue(id),
      onDeleteNeeded: () => undefined,
      encryptionKey: () => null,
      settings: () => settings,
    },
  });
  transfers2.start();
  for (let i = 0; i < 300; i++) {
    if (index.get(nodeId)?.status === 'ready') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const node = index.get(nodeId)!;
  assert.equal(node.status, 'ready');
  assert.equal(node.chunks.length, 3);
  assert.equal(node.sha256, crypto.createHash('sha256').update(data).digest('hex'));
  const handle = await provider2.openRead('/CartellaResume/resume.bin');
  assert.deepEqual(await handle.read(0, data.length), data);
  await handle.close();
  transfers2.stop();
  void provider;
  fs.rmSync(dir, { recursive: true, force: true });
});
