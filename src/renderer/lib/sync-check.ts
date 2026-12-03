// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Pure classification of the 1.0.2 `sync.check()` result.
 *
 * The button "Cerca modifiche ora" must give three distinct feedbacks:
 *  - `merged`      → success toast (remote index generation was merged)
 *  - `unchanged`   → informational toast (local index already up to date)
 *  - `offline`     → warning toast with the translated E_NOT_AUTHENTICATED text
 *
 * Keeping this mapping pure makes the three branches unit-testable even though
 * the demo backend always reports `{ merged: false, online: true }`.
 */
import type { SyncCheckResult } from '../../shared/types';

export type SyncCheckOutcome =
  | { kind: 'merged'; generation: number }
  | { kind: 'unchanged'; generation: number }
  | { kind: 'offline' };

/** Maps the backend result to the UI feedback branch. */
export function classifySyncCheckResult(result: SyncCheckResult): SyncCheckOutcome {
  if (!result.online) return { kind: 'offline' };
  if (result.merged) return { kind: 'merged', generation: result.generation };
  return { kind: 'unchanged', generation: result.generation };
}
