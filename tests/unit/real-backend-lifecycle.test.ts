// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  AccountInfo,
  AuthState,
  DriveStatus,
  EventMap,
  EventName,
  MountSetupResult,
  SyncCheckResult,
} from '../../src/shared/types';
import type { Logger } from '../../src/main/services/logger';
import { SettingsStore } from '../../src/main/services/settings';
import type { TelegramService } from '../../src/main/services/telegram/contract';
import { emptyAuthState } from '../../src/main/services/telegram/contract';
import type { MountController } from '../../src/main/engine/mount-controller';
import { IndexStore } from '../../src/main/engine/index-store';
import { RealBackend } from '../../src/main/engine/real-backend';
import type { RemoteIndexMessage, RemoteStore } from '../../src/main/engine/remote';

const ACCOUNT: AccountInfo = {
  id: '999',
  displayName: 'Test User',
  firstName: 'Test',
  lastName: 'User',
  username: 'test',
  phoneMasked: '+99 ••• ••• 99',
  premium: false,
  avatarColor: '#2F6FED',
  initials: 'TU',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function onlineState(): AuthState {
  return { ...emptyAuthState('online'), account: ACCOUNT };
}

interface FakeRemote extends RemoteStore {
  label: string;
  calls: string[];
  indexMessages: RemoteIndexMessage[];
  indexPayloads: Map<number, Buffer>;
  nextIndexMessageId: number;
}

/** In-memory Telegram index channel used to test the on-demand sync action. */
function makeFakeRemote(label: string): FakeRemote {
  const calls: string[] = [];
  const indexMessages: RemoteIndexMessage[] = [];
  const indexPayloads = new Map<number, Buffer>();
  let nextIndexMessageId = 5000;
  const remote: FakeRemote = {
    label,
    calls,
    indexMessages,
    indexPayloads,
    nextIndexMessageId,
    ensureDriveChannel: async (title: string) => {
      calls.push(`${label}:ensureDriveChannel:${title}`);
      return { id: '-100999', title };
    },
    createFolderChannel: async (title: string) => {
      calls.push(`${label}:createFolderChannel`);
      return { id: '-100998', title };
    },
    fileLimitBytes: () => 2_040_109_465,
    uploadBuffer: async () => ({ channelId: '-100999', messageId: 1, size: 1 }),
    uploadFile: async () => ({ channelId: '-100999', messageId: 1, size: 1 }),
    downloadRange: async () => Buffer.alloc(0),
    downloadAll: async () => Buffer.alloc(0),
    deleteMessages: async (_channelId: string, ids: number[]) => {
      const removed = new Set(ids);
      for (let i = indexMessages.length - 1; i >= 0; i -= 1) {
        if (removed.has(indexMessages[i]!.messageId)) {
          indexPayloads.delete(indexMessages[i]!.messageId);
          indexMessages.splice(i, 1);
        }
      }
      calls.push(`${label}:deleteMessages`);
    },
    listChannels: async () => {
      calls.push(`${label}:listChannels`);
      return [{ id: '-100999', title: 'Siderale Drive' }];
    },
    listIndexMessages: async () => {
      calls.push(`${label}:listIndexMessages`);
      return [...indexMessages].sort((a, b) => b.generation - a.generation || b.updatedAt - a.updatedAt);
    },
    uploadIndex: async (channelId: string, generation: number, deviceId: string, data: Buffer) => {
      calls.push(`${label}:uploadIndex:${generation}`);
      nextIndexMessageId += 1;
      remote.nextIndexMessageId = nextIndexMessageId;
      const message: RemoteIndexMessage = { messageId: nextIndexMessageId, generation, deviceId, updatedAt: Date.now(), size: data.length };
      indexMessages.push(message);
      indexPayloads.set(message.messageId, Buffer.from(data));
      return message;
    },
    downloadIndexMessage: async (chunk) => {
      calls.push(`${label}:downloadIndexMessage`);
      const payload = indexPayloads.get(chunk.messageId);
      if (!payload) throw new Error('E_REMOTE_MESSAGE_MISSING');
      return Buffer.from(payload);
    },
    listSyncMedia: async () => [],
    close: async () => undefined,
  };
  return remote;
}

class FakeLogger {
  readonly messages: string[] = [];
  constructor(private readonly order: string[] = []) {}
  private push(message: string): void {
    this.messages.push(message);
    this.order.push(`log:${message}`);
  }
  info(scope: string, message: string): void {
    this.push(`info:${scope}:${message}`);
  }
  warn(scope: string, message: string): void {
    this.push(`warn:${scope}:${message}`);
  }
  error(scope: string, message: string): void {
    this.push(`error:${scope}:${message}`);
  }
  debug(scope: string, message: string): void {
    this.push(`debug:${scope}:${message}`);
  }
  onEntry(): () => void {
    return () => undefined;
  }
  list(): never[] {
    return [];
  }
  has(fragment: string): boolean {
    return this.messages.some((message) => message.includes(fragment));
  }
}

interface MountLog {
  events: string[];
}

function makeMountCtl(log: MountLog, status: DriveStatus, order: string[]): MountController {
  const updateStatus = (patch: Partial<DriveStatus>): DriveStatus => Object.assign(status, patch);
  return {
    init: async () => undefined,
    status: () => status,
    mount: async (letter?: string) => {
      order.push(`mount:${letter ?? status.letter ?? '?'}`);
      log.events.push(`mount:${letter ?? status.letter ?? '?'}`);
      return updateStatus({ mounted: true, letter: letter ?? status.letter, mode: 'winfsp', ready: true });
    },
    unmount: async () => {
      order.push('mount:unmount');
      log.events.push('mount:unmount');
      return updateStatus({ mounted: false, letter: null, mode: 'unmounted', ready: true });
    },
    installDriver: async (): Promise<MountSetupResult> => ({ result: 'already_installed', errorCode: null, driverVersion: '2.2' }),
    driverInfo: () => ({ installed: true, version: '2.2', rcloneVersion: '1.76.0' }),
    dispose: async () => undefined,
  };
}

/** Test-only stand-in for DpapiSessionVault: only deletes the session file. */
class FakeVault {
  cleared = 0;
  constructor(
    private readonly file: string,
    private readonly order: string[],
  ) {}
  async load(): Promise<string | null> {
    return null;
  }
  async save(): Promise<void> {
    /* no persistence in tests */
  }
  async clear(): Promise<void> {
    this.cleared += 1;
    this.order.push('vault.clear');
    try {
      if (fs.existsSync(this.file)) fs.unlinkSync(this.file);
    } catch {
      /* ignore */
    }
  }
}

interface BackendHarness {
  backend: RealBackend;
  logger: FakeLogger;
  settings: SettingsStore;
  mountLog: MountLog;
  order: string[];
  remotes: FakeRemote[];
  hooks: Array<{ onAuthChange(state: AuthState): void }>;
  servicesCreated: number;
  vault: FakeVault;
  sessionFile: string;
  credentialsFile: string;
  dir: string;
  cleanup: () => Promise<void>;
}

function makeHarness(): BackendHarness {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-backend-'));
  const cacheDir = path.join(dir, 'cache');
  const logsDir = path.join(dir, 'logs');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(logsDir, { recursive: true });
  const settings = new SettingsStore(dir);
  settings.update({ autoMount: true, driveLetter: 'T' });
  const order: string[] = [];
  const logger = new FakeLogger(order);
  const mountLog: MountLog = { events: [] };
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
  const remotes: FakeRemote[] = [];
  const hooks: Array<{ onAuthChange(state: AuthState): void }> = [];
  // Files that must survive a logout (user data) + one that must not (session).
  const credentialsFile = path.join(dir, 'credentials.bin');
  const sessionFile = path.join(dir, 'session.bin');
  fs.writeFileSync(credentialsFile, Buffer.from('dpapi-encrypted-credentials-placeholder'));
  fs.writeFileSync(sessionFile, Buffer.from('dpapi-encrypted-session-placeholder'));
  const vault = new FakeVault(sessionFile, order);
  const harness = {
    logger,
    settings,
    mountLog,
    order,
    remotes,
    hooks,
    servicesCreated: 0,
    vault,
    sessionFile,
    credentialsFile,
    dir,
  } as BackendHarness;

  harness.backend = new RealBackend({
    logger: logger as unknown as Logger,
    settings,
    dataDir: dir,
    logsDir,
    cacheDir,
    broadcast: ((event: string, payload: unknown) => {
      const suffix =
        event === 'auth' && payload && typeof payload === 'object' && 'phase' in payload
          ? `:${String((payload as { phase?: unknown }).phase)}`
          : '';
      order.push(`broadcast:${event}${suffix}`);
    }) as unknown as <K extends EventName>(event: K, payload: EventMap[K]) => void,
    appVersion: '1.0.2',
    electronVersion: '45.5.0',
    chromeVersion: '130',
    nodeVersion: '24',
    isPortable: false,
    testMode: true,
    localTest: false,
    bundledCredentials: null,
    createTelegram: (telegramHooks) => {
      harness.servicesCreated += 1;
      harness.hooks.push(telegramHooks);
      const remote = makeFakeRemote(`store-${harness.servicesCreated}`);
      harness.remotes.push(remote);
      const service: TelegramService = {
        init: async () => undefined,
        restore: async () => {
          telegramHooks.onAuthChange(emptyAuthState('connecting'));
          telegramHooks.onAuthChange(onlineState());
          return true;
        },
        authState: () => onlineState(),
        startQrLogin: async () => undefined,
        cancelLogin: async () => undefined,
        submitPhone: async () => undefined,
        submitCode: async () => undefined,
        submitPassword: async () => undefined,
        logout: async () => {
          order.push('telegram.logout');
          await vault.clear();
          telegramHooks.onAuthChange(emptyAuthState('logged_out'));
        },
        remote: () => remote,
        isOnline: () => true,
        dispose: async () => undefined,
      };
      return service;
    },
    createMount: () => makeMountCtl(mountLog, status, order),
  });
  harness.cleanup = async () => {
    await harness.backend.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return harness;
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await sleep(20);
  }
  throw new Error('condition not met in time');
}

/** Builds a valid remote index generation payload from a second device. */
function remoteIndexPayloadFrom(remoteDeviceDir: string, build: (index: IndexStore) => void): Buffer {
  const index = new IndexStore(remoteDeviceDir);
  build(index);
  index.save();
  return zlib.gzipSync(Buffer.from(JSON.stringify(index.toRemote()), 'utf8'));
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

test('real account online attaches the store before channel/mount work', async () => {
  const h = makeHarness();
  await h.backend.init();
  const first = h.remotes[0]!;
  assert.equal(h.servicesCreated, 1);
  assert.ok(first.calls.some((call) => call.startsWith('store-1:ensureDriveChannel')), first.calls.join(','));
  assert.deepEqual(h.mountLog.events, ['mount:T']);
  assert.ok(h.logger.has('Telegram storage attached'), h.logger.messages.join('\n'));
  assert.ok(h.logger.has('Drive channel ready:'), h.logger.messages.join('\n'));
  const channels = await h.backend.syncChannels();
  assert.ok(channels.some((channel) => channel.id === '-100999'));
  assert.ok(first.calls.includes('store-1:listChannels'));
  await h.cleanup();
});

test('offline detaches, reconnect re-attaches the new store and re-runs the channel', async () => {
  const h = makeHarness();
  await h.backend.init();
  const first = h.remotes[0]!;
  h.hooks[0]!.onAuthChange(emptyAuthState('offline'));
  await waitFor(() => h.logger.has('Telegram remote store detached (offline)'));
  await assert.rejects(() => h.backend.syncChannels(), /E_NOT_AUTHENTICATED/);
  h.hooks[0]!.onAuthChange(onlineState());
  await waitFor(() => h.logger.has('Telegram storage reattached'));
  const channels = await h.backend.syncChannels();
  assert.ok(channels.length >= 1);
  assert.ok(first.calls.filter((call) => call.startsWith('store-1:listChannels')).length >= 1);
  assert.ok(h.logger.has('Drive channel ready:'), 'channel ensure must run again on reattach');
  await h.cleanup();
});

test('deviceName change restarts the Telegram client and keeps the online session', async () => {
  const h = makeHarness();
  await h.backend.init();
  assert.equal(h.servicesCreated, 1);
  await h.backend.updateSettings({ deviceName: 'Test Laptop' });
  assert.equal(h.servicesCreated, 2, 'a device-name change must recreate the GramJS client');
  assert.equal(h.settings.get().deviceName, 'Test Laptop');
  await waitFor(() => h.logger.has('Telegram storage reattached'));
  assert.equal(h.backend.authState().phase, 'online');
  assert.ok(h.logger.has('Device name changed: restarting Telegram client'));
  await h.cleanup();
});

// ---------------------------------------------------------------------------
// On-demand index sync ("Cerca modifiche ora")
// ---------------------------------------------------------------------------

test('checkForChanges pulls a newer remote generation, merges and pushes pending changes', async () => {
  const h = makeHarness();
  await h.backend.init();
  const remote = h.remotes[0]!;
  const payload = remoteIndexPayloadFrom(path.join(h.dir, 'device-b'), (other) => {
    const folder = other.createFolder('root', 'Da B');
    other.upsertFile(folder.id, 'remoto.txt', 11, '/tmp/stub', false);
  });
  // The second device pushes generation 2; our local index is at generation 0.
  await remote.uploadIndex('-100999', 2, 'device-b', payload);

  const result: SyncCheckResult = await h.backend.checkForChanges();
  assert.equal(result.online, true);
  assert.equal(result.merged, true, 'a newer remote generation must be merged');
  assert.ok(result.generation >= 3, `local generation should advance after merge+push: ${result.generation}`);
  const entries = await h.backend.list('/Da B');
  assert.ok(entries.some((entry) => entry.name === 'remoto.txt'), JSON.stringify(entries));
  assert.ok(h.logger.has('On-demand index check:'), h.logger.messages.join('\n'));

  const remoteIndexes = await remote.listIndexMessages('-100999');
  assert.equal(remoteIndexes[0]!.generation, result.generation, 'merged local state must be pushed as the newest generation');
  assert.ok(remoteIndexes.length >= 2);

  // Second check with no local/remote change: no merge, no extra push.
  const messagesBefore = (await remote.listIndexMessages('-100999')).length;
  const second = await h.backend.checkForChanges();
  assert.equal(second.online, true);
  assert.equal(second.merged, false);
  assert.equal(second.generation, result.generation);
  assert.equal((await remote.listIndexMessages('-100999')).length, messagesBefore, 'no-op check must not push a new generation');
  await h.cleanup();
});

test('checkForChanges is a safe no-op while offline', async () => {
  const h = makeHarness();
  await h.backend.init();
  const remote = h.remotes[0]!;
  h.hooks[0]!.onAuthChange(emptyAuthState('offline'));
  await waitFor(() => h.logger.has('Telegram remote store detached (offline)'));
  const callsBefore = remote.calls.length;
  const result = await h.backend.checkForChanges();
  assert.equal(result.online, false);
  assert.equal(result.merged, false);
  assert.equal(typeof result.generation, 'number');
  assert.equal(remote.calls.length, callsBefore, 'offline check must not touch the remote store');
  assert.ok(h.logger.has('On-demand index check skipped: Telegram offline'));
  await h.cleanup();
});

// ---------------------------------------------------------------------------
// Logout verification (no real Telegram logout)
// ---------------------------------------------------------------------------

test('logout order: unmount -> detach/stop -> Telegram logout -> vault clear -> logged_out; user data kept; login reattaches', async () => {
  const h = makeHarness();
  await h.backend.init();
  const credentialsBefore = fs.readFileSync(h.credentialsFile);
  const indexFile = path.join(h.dir, 'index', 'index.json');
  const settingsFile = path.join(h.dir, 'settings.json');
  assert.ok(fs.existsSync(indexFile), 'index file should exist after init');
  assert.ok(fs.existsSync(settingsFile));
  assert.ok(fs.existsSync(h.sessionFile));
  const mountsBefore = h.mountLog.events.filter((event) => event.startsWith('mount:')).length;
  h.order.length = 0;

  await h.backend.logout();

  const indexOf = (predicate: (entry: string) => boolean): number => h.order.findIndex(predicate);
  const unmountIndex = indexOf((entry) => entry === 'mount:unmount');
  const stopIndex = indexOf((entry) => entry.includes('transfers and index sync stopped'));
  const detachIndex = indexOf((entry) => entry.includes('Telegram remote store detached (logged_out)'));
  const logoutIndex = indexOf((entry) => entry === 'telegram.logout');
  const vaultIndex = indexOf((entry) => entry === 'vault.clear');
  const loggedOutIndex = indexOf((entry) => entry === 'broadcast:auth:logged_out');
  assert.ok(unmountIndex >= 0, `missing unmount: ${h.order.join('\n')}`);
  assert.ok(stopIndex > unmountIndex, 'index-sync/transfers must stop after unmount');
  assert.ok(detachIndex > stopIndex, 'proxy detach must follow the engine stop');
  assert.ok(logoutIndex > detachIndex, 'Telegram logout must run after the local detach');
  assert.ok(vaultIndex > logoutIndex, 'vault clear must run after Telegram logout');
  assert.ok(loggedOutIndex > vaultIndex, 'logged_out must be broadcast last');

  assert.equal(h.vault.cleared, 1);
  assert.equal(fs.existsSync(h.sessionFile), false, 'session file must be gone');
  assert.deepEqual(fs.readFileSync(h.credentialsFile), credentialsBefore, 'credentials.bin must be untouched');
  assert.ok(fs.existsSync(indexFile), 'index must be kept');
  assert.ok(fs.existsSync(settingsFile), 'settings must be kept');
  assert.equal(h.backend.authState().phase, 'logged_out');
  await assert.rejects(() => h.backend.syncChannels(), /E_NOT_AUTHENTICATED/);

  // A subsequent fake login reattaches the store and remounts the drive.
  h.hooks.at(-1)!.onAuthChange(onlineState());
  await waitFor(() => h.mountLog.events.filter((event) => event.startsWith('mount:')).length === mountsBefore + 1);
  await waitFor(() => h.logger.has('Telegram storage reattached'));
  assert.equal(h.backend.authState().phase, 'online');
  const channels = await h.backend.syncChannels();
  assert.ok(channels.some((channel) => channel.id === '-100999'));
  await h.cleanup();
});
