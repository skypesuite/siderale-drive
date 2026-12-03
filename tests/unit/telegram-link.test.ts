// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteProxy, TelegramLink, type TelegramLinkLogLevel } from '../../src/main/engine/telegram-link';
import type { RemoteStore } from '../../src/main/engine/remote';

interface FakeRemote extends RemoteStore {
  label: string;
}

function fakeRemote(label: string, calls: string[] = []): FakeRemote {
  const chunk = { channelId: '-1001', messageId: 1, size: 4 };
  return {
    label,
    ensureDriveChannel: async () => {
      calls.push(`${label}:ensureDriveChannel`);
      return { id: '-1001', title: 'Siderale Drive' };
    },
    createFolderChannel: async () => {
      calls.push(`${label}:createFolderChannel`);
      return { id: '-1002', title: 'folder' };
    },
    fileLimitBytes: () => 3_900_000_000,
    uploadBuffer: async () => {
      calls.push(`${label}:uploadBuffer`);
      return chunk;
    },
    uploadFile: async () => {
      calls.push(`${label}:uploadFile`);
      return chunk;
    },
    downloadRange: async () => {
      calls.push(`${label}:downloadRange`);
      return Buffer.from('data');
    },
    downloadAll: async () => {
      calls.push(`${label}:downloadAll`);
      return Buffer.from('data');
    },
    deleteMessages: async () => {
      calls.push(`${label}:deleteMessages`);
    },
    listChannels: async () => {
      calls.push(`${label}:listChannels`);
      return [];
    },
    listIndexMessages: async () => {
      calls.push(`${label}:listIndexMessages`);
      return [];
    },
    uploadIndex: async () => {
      calls.push(`${label}:uploadIndex`);
      return { messageId: 1, generation: 1, deviceId: 'd', updatedAt: 1, size: 4 };
    },
    downloadIndexMessage: async () => {
      calls.push(`${label}:downloadIndexMessage`);
      return Buffer.from('data');
    },
    listSyncMedia: async () => {
      calls.push(`${label}:listSyncMedia`);
      return [];
    },
    close: async () => {
      calls.push(`${label}:close`);
    },
  };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

interface Harness {
  proxy: RemoteProxy;
  link: TelegramLink;
  events: string[];
  logs: string[];
  activations: number;
  deactivations: string[];
  setRemote: (remote: RemoteStore) => void;
}

function makeHarness(options: {
  remote?: FakeRemote;
  activate?: (remote: RemoteStore) => Promise<void>;
} = {}): Harness {
  const proxy = new RemoteProxy();
  let remote: RemoteStore = options.remote ?? fakeRemote('A');
  const events: string[] = [];
  const logs: string[] = [];
  const deactivations: string[] = [];
  const state = {
    activations: 0,
    setRemote: (next: RemoteStore) => {
      remote = next;
    },
  } as Harness;
  const link = new TelegramLink({
    proxy,
    resolveRemote: () => remote,
    activate: async (active) => {
      state.activations += 1;
      events.push('activate');
      if (options.activate) await options.activate(active);
    },
    deactivate: (reason) => {
      deactivations.push(reason);
      events.push(`deactivate:${reason}`);
    },
    log: (level: TelegramLinkLogLevel, message: string) => {
      logs.push(`${level}:${message}`);
    },
  });
  return Object.assign(state, { proxy, link, events, logs, deactivations });
}

test('online attaches the live store and runs activation', async () => {
  const calls: string[] = [];
  const h = makeHarness({ remote: fakeRemote('A', calls) });
  assert.equal(h.proxy.isAttached(), false);
  await h.link.handleAuthState({ phase: 'online' });
  assert.equal(h.link.isAttached(), true);
  assert.equal(h.proxy.isAttached(), true);
  assert.deepEqual(h.events, ['activate']);
  // The engine only ever talks to the proxy, which delegates to the live store.
  const channel = await h.proxy.ensureDriveChannel('Siderale Drive', 'about');
  assert.deepEqual(channel, { id: '-1001', title: 'Siderale Drive' });
  assert.deepEqual(calls, ['A:ensureDriveChannel']);
  assert.ok(h.logs.includes('info:Telegram storage attached'));
});

test('offline, error and logged_out detach and stop the engines once', async () => {
  for (const phase of ['offline', 'error', 'logged_out'] as const) {
    const h = makeHarness();
    await h.link.handleAuthState({ phase: 'online' });
    assert.equal(h.link.isAttached(), true, phase);
    await h.link.handleAuthState({ phase });
    assert.equal(h.link.isAttached(), false, phase);
    assert.deepEqual(h.deactivations, [phase === 'logged_out' ? 'logged_out' : phase], phase);
    // Detached proxy throws E_NOT_AUTHENTICATED synchronously.
    assert.throws(() => h.proxy.ensureDriveChannel('x', 'y'), /E_NOT_AUTHENTICATED/);
    // A second offline-ish notification must not stop the engines twice.
    await h.link.handleAuthState({ phase: 'offline' });
    assert.equal(h.deactivations.length, 1, `${phase} duplicate deactivate`);
  }
});

test('reconnect reattaches the new store and reports "reattached"', async () => {
  const firstCalls: string[] = [];
  const secondCalls: string[] = [];
  const h = makeHarness({ remote: fakeRemote('A', firstCalls) });
  await h.link.handleAuthState({ phase: 'online' });
  await h.proxy.ensureDriveChannel('Siderale Drive', 'about');
  await h.link.handleAuthState({ phase: 'offline' });
  h.setRemote(fakeRemote('B', secondCalls));
  await h.link.handleAuthState({ phase: 'online' });
  assert.equal(h.link.isAttached(), true);
  await h.proxy.ensureDriveChannel('Siderale Drive', 'about');
  assert.deepEqual(firstCalls, ['A:ensureDriveChannel']);
  assert.deepEqual(secondCalls, ['B:ensureDriveChannel']);
  assert.equal(h.activations, 2);
  assert.ok(h.logs.includes('info:Telegram storage reattached'), h.logs.join('\n'));
});

test('repeated and concurrent online notifications run activation only once', async () => {
  const gate = deferred();
  let activations = 0;
  const h = makeHarness({
    activate: async () => {
      activations += 1;
      await gate.promise;
    },
  });
  const first = h.link.handleAuthState({ phase: 'online' });
  const second = h.link.handleAuthState({ phase: 'online' });
  assert.equal(first, second, 'concurrent online calls must share one activation promise');
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(activations, 1);
  await h.link.handleAuthState({ phase: 'online' });
  assert.equal(activations, 1, 'idempotent once attached');
  assert.equal(h.link.isAttached(), true);
});

test('an activation that finishes after a disconnect cannot leave a stale store', async () => {
  const gate = deferred();
  const h = makeHarness({ activate: () => gate.promise });
  const activation = h.link.handleAuthState({ phase: 'online' });
  await h.link.handleAuthState({ phase: 'offline' });
  assert.equal(h.link.isAttached(), false);
  gate.resolve();
  await activation;
  await h.link.waitForIdle();
  assert.equal(h.link.isAttached(), false);
  assert.equal(h.proxy.isAttached(), false);
  assert.throws(() => h.proxy.fileLimitBytes(), /E_NOT_AUTHENTICATED/);
});

test('online during a stale activation reattaches after it settles', async () => {
  const gate = deferred();
  const h = makeHarness({
    activate: async () => {
      if (h.activations === 1) await gate.promise;
    },
  });
  const first = h.link.handleAuthState({ phase: 'online' });
  await h.link.handleAuthState({ phase: 'offline' });
  h.setRemote(fakeRemote('B'));
  const second = h.link.handleAuthState({ phase: 'online' });
  gate.resolve();
  await first;
  await second;
  await h.link.waitForIdle();
  assert.equal(h.activations, 2);
  assert.equal(h.link.isAttached(), true);
  await h.proxy.ensureDriveChannel('Siderale Drive', 'about');
});

test('activation failures detach the proxy and stop the engines', async () => {
  const h = makeHarness({
    activate: () => Promise.reject(new Error('E_CHANNEL_CREATE_FAILED')),
  });
  await h.link.handleAuthState({ phase: 'online' });
  await h.link.waitForIdle();
  assert.equal(h.link.isAttached(), false);
  assert.deepEqual(h.deactivations, ['error']);
  assert.throws(() => h.proxy.fileLimitBytes(), /E_NOT_AUTHENTICATED/);
});

test('dispose detaches and refuses further online notifications', async () => {
  const h = makeHarness();
  await h.link.handleAuthState({ phase: 'online' });
  h.link.dispose();
  assert.equal(h.link.isAttached(), false);
  assert.equal(h.deactivations.at(-1), 'dispose');
  await h.link.handleAuthState({ phase: 'online' });
  assert.equal(h.link.isAttached(), false);
  assert.equal(h.activations, 1);
});
