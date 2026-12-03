// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Small, dependency-free throttling primitives shared by the storage engine.
 *
 * Both are pure (no Electron, timers only by the caller) so their maths is unit
 * tested in isolation.
 */

/**
 * Concurrency limiter whose limit can change at runtime (the user edits
 * `downloadConcurrency` in Settings while downloads are in flight).
 *
 * `acquire()` resolves with a `release` function that must be called exactly
 * once when the guarded operation finishes.
 */
export class DynamicSemaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private readonly limit: () => number;

  constructor(limit: () => number) {
    this.limit = limit;
  }

  private currentLimit(): number {
    const value = Math.floor(Number(this.limit()));
    if (!Number.isFinite(value) || value < 1) return 1;
    return value;
  }

  acquire(): Promise<() => void> {
    return new Promise<() => void>((resolve) => {
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        this.active = Math.max(0, this.active - 1);
        this.drain();
      };
      this.waiters.push(() => resolve(release));
      this.drain();
    });
  }

  /** Re-evaluates the limit (call after a settings change so queued work can start). */
  refresh(): void {
    this.drain();
  }

  get activeCount(): number {
    return this.active;
  }

  get pendingCount(): number {
    return this.waiters.length;
  }

  private drain(): void {
    while (this.active < this.currentLimit()) {
      const next = this.waiters.shift();
      if (!next) return;
      this.active += 1;
      next();
    }
  }
}

/**
 * Expected-elapsed upload throttle.
 *
 * The caller reserves the payload size it is about to send. Consecutive
 * reservations are spaced by `bytes / bytesPerSecond` seconds, starting from the
 * moment the previous transfer was *expected* to finish. If the actual upload is
 * slower than the limit the delay becomes zero (the next reservation starts
 * immediately, because the allowance was already consumed by real transfer
 * time). With concurrent uploads sharing one limiter the average throughput of
 * the account stays at or below the configured limit.
 *
 * `bytes` must be the on-the-wire payload size (encrypted payload, including
 * AES-GCM overhead), which is what the transfer manager passes.
 */
export class ThroughputLimiter {
  private nextAllowedAt = 0;
  private readonly bytesPerSecond: () => number;

  constructor(bytesPerSecond: () => number) {
    this.bytesPerSecond = bytesPerSecond;
  }

  /**
   * Reserves `bytes` and returns how many milliseconds the caller must wait
   * before starting the transfer. Deterministic for a injected `now`.
   */
  reserve(bytes: number, now: number = Date.now()): number {
    const rate = Number(this.bytesPerSecond());
    const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
    if (!Number.isFinite(rate) || rate <= 0) {
      // Limit disabled: never delay, and forget any pending reservation.
      this.nextAllowedAt = now;
      return 0;
    }
    const durationMs = (safeBytes / rate) * 1000;
    const startAt = Math.max(now, this.nextAllowedAt);
    this.nextAllowedAt = startAt + durationMs;
    return Math.max(0, startAt - now);
  }

  /** Reserves and waits; the transfer itself is not awaited here. */
  async wait(bytes: number): Promise<void> {
    const delayMs = this.reserve(bytes);
    if (delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
  }

  reset(): void {
    this.nextAllowedAt = 0;
  }

  /** Milliseconds timestamp at which the next transfer is allowed (tests/diagnostics). */
  nextAllowed(): number {
    return this.nextAllowedAt;
  }
}
