// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Live-refresh primitives for the Drive page.
 *
 * The backend broadcasts `drive` and `space` events for every structural
 * change (Explorer/WebDAV writes, transfer completion, multi-PC index merges).
 * Reloading on every event would hammer the IPC bridge, so triggers are
 * coalesced with a short trailing debounce. Responses are protected by a
 * monotonically increasing request id: a slow response for an older request
 * (or for a folder the user already left) must never overwrite newer data.
 *
 * Both primitives are pure and inject their timer scheduler, which keeps them
 * unit-testable without waiting on real time.
 */

/** Debounce delay for background listing refresh (within the 250-400 ms spec). */
export const LIVE_REFRESH_DELAY_MS = 300;

/** Minimal timer scheduler contract so tests can use a fake clock. */
export interface TimerScheduler {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultScheduler: TimerScheduler = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

export interface LiveRefreshHandle {
  /** Coalesce repeated triggers into a single trailing refresh. */
  schedule(): void;
  /** Run a pending refresh immediately (and reset the debounce). */
  flush(): void;
  /** Drop any pending refresh (e.g. component unmount). */
  cancel(): void;
  /** True while a refresh is waiting for the debounce window to elapse. */
  isPending(): boolean;
}

export interface LiveRefreshOptions {
  delayMs?: number;
  scheduler?: TimerScheduler;
}

/**
 * Creates a trailing-edge debouncer around `refresh`. Any number of
 * `schedule()` calls inside the window result in exactly one `refresh()`,
 * executed once the window elapses.
 */
export function createLiveRefresh(
  refresh: () => void,
  options: LiveRefreshOptions = {},
): LiveRefreshHandle {
  const delayMs = options.delayMs ?? LIVE_REFRESH_DELAY_MS;
  const scheduler = options.scheduler ?? defaultScheduler;
  let timer: unknown = null;
  let pending = false;

  const run = () => {
    timer = null;
    if (!pending) return;
    pending = false;
    refresh();
  };

  return {
    schedule() {
      pending = true;
      if (timer !== null) scheduler.clearTimeout(timer);
      timer = scheduler.setTimeout(run, delayMs);
    },
    flush() {
      if (timer !== null) {
        scheduler.clearTimeout(timer);
        timer = null;
      }
      if (!pending) return;
      pending = false;
      refresh();
    },
    cancel() {
      if (timer !== null) {
        scheduler.clearTimeout(timer);
        timer = null;
      }
      pending = false;
    },
    isPending() {
      return pending;
    },
  };
}

export interface RequestSequencer {
  /** Starts a new request and returns its sequence id. */
  next(): number;
  /** True only for the most recently started request. */
  isLatest(requestId: number): boolean;
  /** Most recently issued request id (0 before the first request). */
  latest(): number;
}

/** Monotonic request ids used to discard stale async responses. */
export function createRequestSequencer(): RequestSequencer {
  let latest = 0;
  return {
    next() {
      latest += 1;
      return latest;
    },
    isLatest(requestId) {
      return requestId === latest;
    },
    latest() {
      return latest;
    },
  };
}
