// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChunkCache } from '../../../src/main/engine/cache';
import { IndexStore } from '../../../src/main/engine/index-store';
import { MockRemoteStore } from '../../../src/main/engine/mock-remote';
import { LocalDriveProvider } from '../../../src/main/engine/provider';
import type { RemoteStore } from '../../../src/main/engine/remote';
import { TransferManager } from '../../../src/main/engine/transfers';
import { DEFAULT_SETTINGS } from '../../../src/main/services/settings';
import type { Settings } from '../../../src/shared/types';

export interface TestLogger {
  info(scope: string, msg: string): void;
  warn(scope: string, msg: string): void;
  error(scope: string, msg: string, err?: unknown): void;
  anon?(token: string): string;
}

/** No-op logger with a deterministic (unsalted) anonymous id for engine tests. */
export const silentLogger: TestLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  anon: (token: string) => crypto.createHash('sha256').update(token).digest('hex').slice(0, 8),
};

export interface Env {
  dir: string;
  logsDir: string;
  stagingDir: string;
  index: IndexStore;
  innerRemote: MockRemoteStore;
  remote: RemoteStore;
  cache: ChunkCache;
  provider: LocalDriveProvider;
  transfers: TransferManager;
  settings: Settings;
  logger: TestLogger;
  /** Stops the transfer timers and removes the temp dir. */
  close(): void;
}

export interface EnvOptions {
  dir?: string;
  logger?: TestLogger;
  settings?: Partial<Settings>;
  chunkSize?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  /** Lets a test wrap the inner mock store (e.g. to inject delete failures). */
  remoteFactory?: (inner: MockRemoteStore) => RemoteStore;
  remote?: RemoteStore;
}

export function makeEnv(options: EnvOptions = {}): Env {
  const dir = options.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-del-'));
  const logsDir = path.join(dir, 'logs');
  const stagingDir = path.join(dir, 'staging');
  fs.mkdirSync(logsDir, { recursive: true });
  const settings: Settings = { ...DEFAULT_SETTINGS, uploadConcurrency: 1, ...options.settings };
  const logger = options.logger ?? silentLogger;
  const index = new IndexStore(dir);
  const innerRemote = new MockRemoteStore(dir);
  const remote = options.remoteFactory ? options.remoteFactory(innerRemote) : (options.remote ?? innerRemote);
  const cache = new ChunkCache(path.join(dir, 'cache'), () => 64 * 1024 * 1024);
  let providerRef: LocalDriveProvider | null = null;
  const transfers = new TransferManager({
    index,
    remote,
    dataDir: dir,
    cache,
    chunkSize: options.chunkSize,
    deletionRetryBaseMs: options.retryBaseMs ?? 20,
    deletionRetryMaxMs: options.retryMaxMs ?? 120,
    deleteNode: (nodeId) => (providerRef ? providerRef.removeNodeById(nodeId) : false),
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
      onUploadNeeded: (nodeId) => transfers.enqueue(nodeId),
      onDeleteNeeded: (channelId, ids) => transfers.enqueueDeletion(channelId, ids),
      onNodesRemoved: (nodeIds) => transfers.purgeNodes(nodeIds),
      encryptionKey: () => null,
      settings: () => settings,
    },
  });
  providerRef = provider;
  return {
    dir,
    logsDir,
    stagingDir,
    index,
    innerRemote,
    remote,
    cache,
    provider,
    transfers,
    settings,
    logger,
    close: () => {
      transfers.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitFor(predicate: () => boolean, timeoutMs = 10_000, label = 'condition'): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await sleep(20);
  }
  throw new Error(`timeout waiting for ${label}`);
}

export async function writeFile(env: Env, virtualPath: string, data: Buffer): Promise<string> {
  const parent = virtualPath.slice(0, virtualPath.lastIndexOf('/')) || '/';
  if (parent !== '/' && !env.index.resolve(parent)) await env.provider.mkdir(parent);
  const writer = await env.provider.beginWrite(virtualPath, data.length);
  await writer.write(0, data);
  await writer.finish();
  return env.index.resolve(virtualPath)!.id;
}

export async function waitReady(env: Env, nodeId: string, timeoutMs = 20_000): Promise<void> {
  await waitFor(() => {
    const node = env.index.get(nodeId);
    return node?.status === 'ready' || node?.status === 'error';
  }, timeoutMs, 'upload ready');
  const node = env.index.get(nodeId);
  if (node?.status === 'error') throw new Error(`upload failed: ${node.errorCode}`);
}

/** Number of Telegram message payload files currently stored by MockRemoteStore. */
export function remoteMessageFiles(env: Env): string[] {
  const dir = path.join(env.dir, 'mock-telegram', 'channels');
  const out: string[] = [];
  const walk = (current: string): void => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.bin')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

export function stagingFiles(env: Env): string[] {
  try {
    return fs.readdirSync(env.stagingDir);
  } catch {
    return [];
  }
}

export function indexFileText(env: Env): string {
  return fs.readFileSync(path.join(env.dir, 'index', 'index.json'), 'utf8');
}

export function savedNode(env: Env, nodeId: string): Record<string, unknown> | undefined {
  const parsed = JSON.parse(indexFileText(env)) as { nodes: Array<Record<string, unknown>> };
  return parsed.nodes.find((node) => node.id === nodeId);
}

export function transfersFile(env: Env): { jobs: unknown[]; deletions: Array<{ messageIds: number[] }>; lastDeletionError?: string | null } {
  return JSON.parse(fs.readFileSync(path.join(env.dir, 'transfers.json'), 'utf8'));
}

/** Deliberately failing remote wrapper used to exercise the persistent retry queue. */
export function failingRemote(
  inner: MockRemoteStore,
  shouldFail: () => boolean,
  onAttempt?: () => void,
): RemoteStore {
  return new Proxy(inner, {
    get(target, prop) {
      if (prop === 'deleteMessages') {
        return async (channelId: string, messageIds: number[]) => {
          onAttempt?.();
          if (shouldFail()) {
            const error = new Error('E_FLOOD_WAIT') as Error & { seconds?: number };
            error.seconds = 0.02;
            throw error;
          }
          return target.deleteMessages(channelId, messageIds);
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** Remote wrapper that delays chunk uploads, to delete a file while a chunk is in flight. */
export function slowUploadRemote(inner: MockRemoteStore, delayMs: number): RemoteStore {
  return new Proxy(inner, {
    get(target, prop) {
      if (prop === 'uploadBuffer') {
        return async (...args: Parameters<MockRemoteStore['uploadBuffer']>) => {
          await sleep(delayMs);
          return target.uploadBuffer(...args);
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
