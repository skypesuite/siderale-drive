// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import { DynamicSemaphore, ThroughputLimiter } from '../../src/main/engine/limits';

test('DynamicSemaphore limits concurrency and drains waiters on release', async () => {
  const semaphore = new DynamicSemaphore(() => 1);
  const first = await semaphore.acquire();
  assert.equal(semaphore.activeCount, 1);
  let secondResolved = false;
  const secondPromise = semaphore.acquire().then((release) => {
    secondResolved = true;
    return release;
  });
  await Promise.resolve();
  assert.equal(secondResolved, false, 'second slot must wait');
  assert.equal(semaphore.pendingCount, 1);
  first();
  const second = await secondPromise;
  assert.equal(secondResolved, true);
  assert.equal(semaphore.activeCount, 1);
  second();
  assert.equal(semaphore.activeCount, 0);
});

test('DynamicSemaphore honours a live limit increase after refresh', async () => {
  let limit = 1;
  const semaphore = new DynamicSemaphore(() => limit);
  const first = await semaphore.acquire();
  const pending = semaphore.acquire();
  await Promise.resolve();
  assert.equal(semaphore.pendingCount, 1);
  limit = 3;
  semaphore.refresh();
  const second = await pending;
  assert.equal(semaphore.activeCount, 2);
  // A decrease never kills in-flight work, but blocks additional acquisitions.
  limit = 1;
  const pendingThird = semaphore.acquire();
  await Promise.resolve();
  first();
  second();
  const third = await pendingThird;
  assert.equal(semaphore.activeCount, 1);
  third();
  assert.equal(semaphore.activeCount, 0);
});

test('DynamicSemaphore is released exactly once and sanitises invalid limits', async () => {
  const semaphore = new DynamicSemaphore(() => Number.NaN);
  const release = await semaphore.acquire();
  release();
  release();
  assert.equal(semaphore.activeCount, 0);
});

test('ThroughputLimiter spaces reservations by bytes/rate', () => {
  const rate = 1000; // bytes per second
  const limiter = new ThroughputLimiter(() => rate);
  // Back-to-back reservations: no delay and exactly rate bytes per second.
  assert.equal(limiter.reserve(500, 0), 0);
  assert.equal(limiter.reserve(500, 500), 0);
  assert.equal(limiter.reserve(500, 1000), 0);
  assert.equal(limiter.nextAllowed(), 1500);
  assert.equal(1500 / (limiter.nextAllowed() / 1000), rate);
  // Halfway through the expected duration of the next chunk: must wait 500 ms.
  assert.equal(limiter.reserve(500, 1500 + 0), 0);
  assert.equal(limiter.nextAllowed(), 2000);
  assert.equal(limiter.reserve(500, 1750), 250);
  assert.equal(limiter.nextAllowed(), 2500);
  // Long idle: no accumulated credit, no delay.
  assert.equal(limiter.reserve(250, 5000), 0);
  assert.equal(limiter.nextAllowed(), 5250);
  limiter.reset();
  assert.equal(limiter.nextAllowed(), 0);
});

test('ThroughputLimiter accepts the on-the-wire payload size (encryption overhead counted)', () => {
  const rate = 1000;
  const limiter = new ThroughputLimiter(() => rate);
  const plainChunk = 1000;
  const encryptedChunk = plainChunk + 28; // AES-GCM: 12-byte nonce + 16-byte tag
  assert.equal(limiter.reserve(encryptedChunk, 0), 0);
  // The caller reserves the encrypted size, so the limit reflects real bytes.
  assert.equal(limiter.nextAllowed(), encryptedChunk);
  assert.equal(limiter.reserve(encryptedChunk, encryptedChunk), 0);
  assert.equal(limiter.nextAllowed(), encryptedChunk * 2);
});

test('ThroughputLimiter is disabled when the limit is zero or invalid', () => {
  for (const rate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const limiter = new ThroughputLimiter(() => rate);
    assert.equal(limiter.reserve(10 * 1024 * 1024, 0), 0, `rate=${rate}`);
    assert.equal(limiter.nextAllowed(), 0);
  }
});
