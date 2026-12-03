// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Space presentation helpers.
 *
 * Telegram does not enforce a total storage quota: the UI must never render a
 * fake capacity or a percentage of "total space". Only the used amount is real;
 * capacity is always reported as unlimited. The soft warning threshold is a
 * responsible-use reminder, not a quota.
 */
import type { Lang, TranslateFn } from '../i18n';
import { formatBytes } from './format';

export interface SpaceSummary {
  /** Localised used amount, e.g. "13,3 GB". */
  used: string;
  /** Localised capacity label; always the "unlimited" value. */
  capacity: string;
  /** True because Telegram has no total quota (kept explicit for callers/tests). */
  unlimited: boolean;
}

/**
 * Builds the labels shown in the Drive hero and the status bar. `limitBytes` is
 * accepted for call-site clarity but deliberately ignored: even if an old
 * backend still reports a numeric limit, the UI never presents it as capacity
 * nor computes percentages of it.
 */
export function formatSpaceSummary(
  usedBytes: number | null | undefined,
  limitBytes: number | null | undefined,
  lang: Lang,
  t: TranslateFn,
): SpaceSummary {
  void limitBytes;
  return {
    used: formatBytes(usedBytes ?? 0, lang),
    capacity: t('space.unlimited'),
    unlimited: true,
  };
}

/** True when the used space exceeds the configured responsible-use reminder. */
export function isSpaceOverReminder(
  usedBytes: number | null | undefined,
  warnBytes: number | null | undefined,
): boolean {
  if (typeof usedBytes !== 'number' || !Number.isFinite(usedBytes)) return false;
  if (typeof warnBytes !== 'number' || !Number.isFinite(warnBytes) || warnBytes <= 0) return false;
  return usedBytes >= warnBytes;
}

/** Localised reminder text (practical, no quota wording). */
export function formatSpaceReminder(
  warnBytes: number | null | undefined,
  lang: Lang,
  t: TranslateFn,
): string {
  return t('space.reminder', { size: formatBytes(warnBytes ?? 0, lang) });
}
