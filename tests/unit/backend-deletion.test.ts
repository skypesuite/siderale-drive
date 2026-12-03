// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IndexStore } from '../../src/main/engine/index-store';
import { MockRemoteStore } from '../../src/main/engine/mock-remote';
import type { MountController } from '../../src/main/engine/mount-controller';
import { RealBackend } from '../../src/main/engine/real-backend';
import { IPC } from '../../src/shared/ipc';
import type { DriveStatus, EventMap, EventName } from '../../src/shared/types';
import { Logger } from '../../src/main/services/logger';
import { SettingsStore } from '../../src/main/services/settings';

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMount(): MountController {
  const status: DriveStatus = {
    mounted: false,
    letter: null,
    mode: 'unmounted',
    driverInstalled: true,
    driverVersion: '2.2',
    ready: true,
    busy: false,
    errorCode: null,
    stagingPath: null,
  };
  return {
    init: async () => undefined,
    status: () => status,
    mount: async () => status,
    unmount: async () => status,
    installDriver: async () => ({ result: 'already_installed', errorCode: null, driverVersion: '2.2' }),
    driverInfo: () => ({ installed: true, version: '2.2', rcloneVersion: '1.76.0' }),
    dispose: async () => undefined,
  };
}

interface BackendHarness {
  dir: string;
  logsDir: string;
  cacheDir: string;
  logger: Logger;
  backend: RealBackend;
  dispose: () => Promise<void>;
}

async function makeBackend(dir: string, limitKBps = 0): Promise<BackendHarness> {
  const logsDir = path.join(dir, 'logs');
  const cacheDir = path.join(dir, 'cache');
  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  const settings = new SettingsStore(dir);
  if (limitKBps > 0) settings.update({ speedLimitKBps: limitKBps });
  const logger = new Logger(logsDir, { dataDir: dir });
  const backend = new RealBackend({
    logger,
    settings,
    dataDir: dir,
    logsDir,
    cacheDir,
    broadcast: (() => undefined) as unknown as <K extends EventName>(event: K, payload: EventMap[K]) => void,
    appVersion: '1.1.0',
    electronVersion: '45.5.0',
    chromeVersion: '130',
    nodeVersion: '24',
    isPortable: false,
    testMode: true,
    localTest: true,
    bundledCredentials: null,
    createTelegram: () => {
      throw new Error('createTelegram must not be called in local-test mode');
    },
    createMount: () => makeMount(),
  });
  await backend.init();
  return {
    dir,
    logsDir,
    cacheDir,
    logger,
    backend,
    dispose: async () => {
      await backend.dispose();
      logger.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Seeds a ready file in the index, with its chunk stored in the mock Telegram store. */
async function seedReadyFile(dir: string, name: string, payload: Buffer): Promise<{ nodeId: string; channelId: string }> {
  const seed = new MockRemoteStore(dir);
  const channel = await seed.ensureDriveChannel('Siderale Drive');
  const chunk = await seed.uploadBuffer(channel.id, payload, `${name}.sdr0`, 'caption');
  const index = new IndexStore(dir);
  index.setDriveChannelId(channel.id);
  const file = index.upsertFile('root', name, payload.length, '', false);
  index.updateFile(file.id, {
    status: 'ready',
    sha256: crypto.createHash('sha256').update(payload).digest('hex'),
    chunks: [{ index: 0, messageId: chunk.messageId, size: payload.length, plainSize: payload.length, sha256: null, encrypted: false }],
    channelId: channel.id,
  });
  index.save();
  return { nodeId: file.id, channelId: channel.id };
}

function mockRemoteFiles(dir: string): string[] {
  const root = path.join(dir, 'mock-telegram', 'channels');
  const out: string[] = [];
  const walk = (current: string): void => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.bin')) out.push(full);
    }
  };
  walk(root);
  return out;
}

async function waitForAsync(predicate: () => Promise<boolean> | boolean, timeoutMs = 15_000, label = 'condition'): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timeout waiting for ${label}`);
}

test('RealBackend: remove -> deletionState -> clearLogsAndHistory end-to-end', async () => {
  const dir = tmpDir('sdr-backend-delete-');
  const payload = Buffer.from('hello backend world');
  const { nodeId } = await seedReadyFile(dir, 'BackendFile.txt', payload);
  const harness = await makeBackend(dir);

  const result = await harness.backend.remove(['/BackendFile.txt']);
  assert.equal(result.removed, 1);
  assert.equal(typeof result.pending, 'number');
  await waitForAsync(async () => (await harness.backend.deletionState()).pending === 0, 15_000, 'deletion drain');
  assert.deepEqual(await harness.backend.deletionState(), { pending: 0, lastError: null });
  assert.equal(mockRemoteFiles(dir).length, 0, 'Telegram chunks deleted through the real backend');
  assert.equal((await harness.backend.list('/')).length, 0);
  assert.equal(harness.backend.transfers().length, 0);

  const indexRaw = JSON.parse(fs.readFileSync(path.join(dir, 'index', 'index.json'), 'utf8')) as {
    nodes: Array<Record<string, unknown>>;
  };
  const tombstone = indexRaw.nodes.find((node) => node.id === nodeId)!;
  assert.deepEqual(Object.keys(tombstone).sort(), ['deleted', 'id', 'mtime', 'parentId', 'version']);
  assert.ok(!JSON.stringify(indexRaw).includes('BackendFile'));

  harness.logger.info('test', 'marker entry');
  assert.ok(harness.logger.list().length >= 1);
  await harness.backend.clearLogsAndHistory();
  assert.equal(harness.logger.list().length, 0);
  assert.deepEqual(
    fs.readdirSync(harness.logsDir).filter((name) => name.startsWith('siderale-')),
    [],
  );
  assert.ok(fs.existsSync(path.join(dir, 'index', 'index.json')), 'the index must survive clearAll');
  await harness.dispose();
});

test('RealBackend: transfers.delete cancels a queued upload and removes record + node', async () => {
  const dir = tmpDir('sdr-backend-transfer-');
  const payload = crypto.randomBytes(4096);
  const stagingDir = path.join(dir, 'staging');
  fs.mkdirSync(stagingDir, { recursive: true });
  const stagingPath = path.join(stagingDir, 'pending.part');
  fs.writeFileSync(stagingPath, payload);
  const index = new IndexStore(dir);
  const file = index.upsertFile('root', 'PendingBackend.bin', payload.length, stagingPath, false);
  index.save();

  const harness = await makeBackend(dir, 1);
  const records = harness.backend.transfers();
  assert.equal(records.length, 1, 'the pending upload must be queued at startup');
  await harness.backend.deleteTransfer(records[0]!.id);
  assert.equal(harness.backend.transfers().length, 0, 'the transfer record must disappear');
  assert.equal(fs.existsSync(stagingPath), false, 'staging file must be removed');
  const indexRaw = JSON.parse(fs.readFileSync(path.join(dir, 'index', 'index.json'), 'utf8')) as {
    nodes: Array<Record<string, unknown>>;
  };
  const node = indexRaw.nodes.find((entry) => entry.id === file.id)!;
  assert.equal(node.deleted, true);
  assert.ok(!('name' in node));
  await waitForAsync(async () => (await harness.backend.deletionState()).pending === 0, 15_000, 'deletion drain');
  assert.equal(mockRemoteFiles(dir).length, 0);
  await harness.dispose();
});

test('1.1.0 IPC contract: deletion channels exist, are unique and exposed', () => {
  assert.equal(IPC.driveRemove, 'drive:remove');
  assert.equal(IPC.driveDeletionState, 'drive:deletion-state');
  assert.equal(IPC.transfersDelete, 'transfers:delete');
  assert.equal(IPC.logsClearAll, 'logs:clear-all');
  const channels = Object.values(IPC);
  assert.equal(new Set(channels).size, channels.length, 'IPC channel names must be unique');

  // The preload bridge must map the contract method names to those channels.
  const preload = fs.readFileSync(path.join(process.cwd(), 'src', 'preload', 'index.ts'), 'utf8');
  assert.ok(preload.includes('remove: (paths) => invoke(IPC.driveRemove, paths)'));
  assert.ok(preload.includes('deletionState: () => invoke(IPC.driveDeletionState)'));
  assert.ok(preload.includes('delete: (id) => invoke(IPC.transfersDelete, id)'));
  assert.ok(preload.includes('clearAll: () => invoke(IPC.logsClearAll)'));
  // The main process must register every channel with argument validation.
  const mainIpc = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'ipc.ts'), 'utf8');
  for (const channel of ['IPC.driveRemove', 'IPC.driveDeletionState', 'IPC.transfersDelete', 'IPC.logsClearAll']) {
    assert.ok(mainIpc.includes(channel), `${channel} must be registered`);
  }
});
