// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChunkCache } from '../../src/main/engine/cache';
import { IndexStore } from '../../src/main/engine/index-store';
import { LocalDriveProvider } from '../../src/main/engine/provider';
import type { RemoteChunk, RemoteStore } from '../../src/main/engine/remote';
import { TransferManager } from '../../src/main/engine/transfers';
import type { Settings } from '../../src/shared/types';
import { DEFAULT_SETTINGS } from '../../src/main/services/settings';

const CHUNK = 16 * 1024;
const UPLOAD_DELAY_MS = 60;
const logger = { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ConcurrencyStats {
  active: number;
  maxActive: number;
  perNode: Map<string, number>;
  maxPerNode: number;
}

function makeCountingRemote(stats: ConcurrencyStats): RemoteStore {
  let nextMessageId = 1000;
  const store = {
    ensureDriveChannel: async () => ({ id: 'ch-1', title: 'Siderale Drive' }),
    createFolderChannel: async () => ({ id: 'ch-2', title: 'folder' }),
    fileLimitBytes: () => 3_900_000_000,
    uploadBuffer: async (channelId: string, data: Buffer, _fileName: string, caption: string): Promise<RemoteChunk> => {
      const nodeId = caption.split(':')[1] ?? 'unknown';
      stats.active += 1;
      stats.maxActive = Math.max(stats.maxActive, stats.active);
      const nodeActive = (stats.perNode.get(nodeId) ?? 0) + 1;
      stats.perNode.set(nodeId, nodeActive);
      stats.maxPerNode = Math.max(stats.maxPerNode, nodeActive);
      await sleep(UPLOAD_DELAY_MS);
      stats.active -= 1;
      stats.perNode.set(nodeId, nodeActive - 1);
      nextMessageId += 1;
      return { channelId, messageId: nextMessageId, size: data.length };
    },
    uploadFile: async () => ({ channelId: 'ch-1', messageId: 1, size: 0 }),
    downloadRange: async () => Buffer.alloc(0),
    downloadAll: async () => Buffer.alloc(0),
    deleteMessages: async () => undefined,
    listChannels: async () => [],
    listIndexMessages: async () => [],
    uploadIndex: async () => ({ messageId: 1, generation: 1, deviceId: 'd', updatedAt: 1, size: 1 }),
    downloadIndexMessage: async () => Buffer.alloc(0),
    listSyncMedia: async () => [],
    close: async () => undefined,
  };
  return store as unknown as RemoteStore;
}

interface Env {
  dir: string;
  index: IndexStore;
  provider: LocalDriveProvider;
  transfers: TransferManager;
  close: () => void;
}

function makeEnv(uploadConcurrency: number, stats: ConcurrencyStats): Env {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-concurrency-'));
  const settings: Settings = { ...DEFAULT_SETTINGS, uploadConcurrency, downloadConcurrency: 2, speedLimitKBps: 0 };
  const index = new IndexStore(dir);
  const remote = makeCountingRemote(stats);
  const cache = new ChunkCache(path.join(dir, 'cache'), () => 8 * 1024 * 1024);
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
  return {
    dir,
    index,
    provider,
    transfers,
    close: () => {
      transfers.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function writeNode(env: Env, filePath: string, size: number): Promise<string> {
  const data = crypto.randomBytes(size);
  const writer = await env.provider.beginWrite(filePath, data.length);
  await writer.write(0, data);
  await writer.finish();
  return env.index.resolve(filePath)!.id;
}

async function waitReady(env: Env, nodeIds: string[], timeoutMs = 20_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const allReady = nodeIds.every((id) => env.index.get(id)?.status === 'ready');
    if (allReady) return;
    const failed = nodeIds.find((id) => env.index.get(id)?.status === 'error');
    if (failed) throw new Error(`upload failed: ${env.index.get(failed)?.errorCode}`);
    await sleep(50);
  }
  throw new Error('timeout waiting for uploads');
}

test('uploadConcurrency=2 runs two upload jobs in parallel, one chunk at a time per file', async () => {
  const stats: ConcurrencyStats = { active: 0, maxActive: 0, perNode: new Map(), maxPerNode: 0 };
  const env = makeEnv(2, stats);
  env.transfers.start();
  const nodeA = await writeNode(env, '/a.bin', CHUNK * 2 + 10);
  const nodeB = await writeNode(env, '/b.bin', CHUNK * 2 + 20);
  await waitReady(env, [nodeA, nodeB]);
  assert.ok(stats.maxActive >= 2, `expected 2 parallel uploads, saw ${stats.maxActive}`);
  assert.equal(stats.maxActive, 2, 'must not exceed the configured uploadConcurrency');
  assert.equal(stats.maxPerNode, 1, 'chunks of the same file must stay sequential');
  assert.equal(env.index.get(nodeA)?.status, 'ready');
  assert.equal(env.index.get(nodeB)?.status, 'ready');
  env.close();
});

test('uploadConcurrency=1 keeps uploads strictly sequential', async () => {
  const stats: ConcurrencyStats = { active: 0, maxActive: 0, perNode: new Map(), maxPerNode: 0 };
  const env = makeEnv(1, stats);
  env.transfers.start();
  const nodeA = await writeNode(env, '/a.bin', CHUNK + 5);
  const nodeB = await writeNode(env, '/b.bin', CHUNK + 6);
  await waitReady(env, [nodeA, nodeB]);
  assert.equal(stats.maxActive, 1);
  assert.equal(stats.maxPerNode, 1);
  env.close();
});
