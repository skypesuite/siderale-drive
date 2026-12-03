// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Unit tests for the Drive live-refresh primitives: trailing debounce
 * coalescing and stale-response sequencing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_REFRESH_DELAY_MS,
  createLiveRefresh,
  createRequestSequencer,
} from '../../src/renderer/lib/live-refresh';

interface FakeScheduler {
  scheduler: {
    setTimeout: (callback: () => void, delayMs: number) => unknown;
    clearTimeout: (handle: unknown) => void;
  };
  runAll: () => void;
  pendingCount: () => number;
  delays: number[];
}

function createFakeScheduler(): FakeScheduler {
  let nextHandle = 0;
  const timers = new Map<number, () => void>();
  const delays: number[] = [];
  return {
    scheduler: {
      setTimeout(callback, delayMs) {
        const handle = ++nextHandle;
        timers.set(handle, callback);
        delays.push(delayMs);
        return handle;
      },
      clearTimeout(handle) {
        timers.delete(handle as number);
      },
    },
    runAll() {
      const callbacks = [...timers.values()];
      timers.clear();
      for (const callback of callbacks) callback();
    },
    pendingCount: () => timers.size,
    delays,
  };
}

test('uses a debounce inside the 250-400 ms requirement window', () => {
  assert.ok(LIVE_REFRESH_DELAY_MS >= 250 && LIVE_REFRESH_DELAY_MS <= 400);
});

test('coalesces a burst of triggers into one trailing refresh', () => {
  const fake = createFakeScheduler();
  let runs = 0;
  const live = createLiveRefresh(() => {
    runs += 1;
  }, { scheduler: fake.scheduler, delayMs: 300 });

  live.schedule();
  live.schedule();
  live.schedule();
  assert.equal(runs, 0, 'nothing runs during the debounce window');
  assert.equal(fake.pendingCount(), 1, 'previous timers are cancelled');
  assert.equal(live.isPending(), true);

  fake.runAll();
  assert.equal(runs, 1);
  assert.equal(live.isPending(), false);
  assert.equal(fake.delays.at(-1), 300);
});

test('a later trigger after a completed refresh schedules a new one', () => {
  const fake = createFakeScheduler();
  let runs = 0;
  const live = createLiveRefresh(() => {
    runs += 1;
  }, { scheduler: fake.scheduler, delayMs: 250 });

  live.schedule();
  fake.runAll();
  live.schedule();
  live.schedule();
  fake.runAll();
  assert.equal(runs, 2);
});

test('flush runs a pending refresh immediately and cancels the timer', () => {
  const fake = createFakeScheduler();
  let runs = 0;
  const live = createLiveRefresh(() => {
    runs += 1;
  }, { scheduler: fake.scheduler, delayMs: 300 });

  live.schedule();
  live.flush();
  assert.equal(runs, 1);
  assert.equal(fake.pendingCount(), 0);
  assert.equal(live.isPending(), false);

  live.flush();
  assert.equal(runs, 1, 'flush without a pending refresh is a no-op');
});

test('cancel drops a pending refresh', () => {
  const fake = createFakeScheduler();
  let runs = 0;
  const live = createLiveRefresh(() => {
    runs += 1;
  }, { scheduler: fake.scheduler, delayMs: 300 });

  live.schedule();
  live.cancel();
  assert.equal(live.isPending(), false);
  assert.equal(fake.pendingCount(), 0);
  fake.runAll();
  assert.equal(runs, 0);
});

test('request sequencer only accepts the latest response', () => {
  const sequencer = createRequestSequencer();
  assert.equal(sequencer.latest(), 0);

  const first = sequencer.next();
  const second = sequencer.next();
  const third = sequencer.next();
  assert.equal(first, 1);
  assert.equal(second, 2);
  assert.equal(third, 3);
  assert.equal(sequencer.latest(), 3);

  assert.equal(sequencer.isLatest(first), false, 'stale response must be ignored');
  assert.equal(sequencer.isLatest(second), false, 'stale response must be ignored');
  assert.equal(sequencer.isLatest(third), true);
  assert.equal(sequencer.isLatest(99), false);
});

test('stale-guard simulation: an out-of-order folder response cannot win', async () => {
  const sequencer = createRequestSequencer();
  const applied: string[] = [];
  const response = (requestId: number, folder: string, delayMs: number) =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        if (sequencer.isLatest(requestId)) applied.push(folder);
        resolve();
      }, delayMs);
    });

  const firstId = sequencer.next();
  const slowRoot = response(firstId, 'root', 30);
  const secondId = sequencer.next();
  const fastDocs = response(secondId, 'docs', 5);

  await Promise.all([slowRoot, fastDocs]);
  assert.deepEqual(applied, ['docs']);
});
