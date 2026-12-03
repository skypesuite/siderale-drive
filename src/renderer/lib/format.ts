// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Locale-aware formatting helpers. Every number the interface shows goes
 * through this module so that IT/EN formatting stays consistent (decimal
 * comma vs point, thousands separators, tabular figures are handled in CSS).
 */
import { translate, type Lang } from '../i18n';

const numberFormatters = new Map<string, Intl.NumberFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

function numberFormatter(lang: Lang, digits: number, useGrouping = true): Intl.NumberFormat {
  const key = `${lang}:${digits}:${useGrouping ? 'group' : 'plain'}`;
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(lang === 'it' ? 'it-IT' : 'en-GB', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping,
    });
    numberFormatters.set(key, formatter);
  }
  return formatter;
}

function locale(lang: Lang): string {
  return lang === 'it' ? 'it-IT' : 'en-GB';
}

/** Formats an integer/large count with locale grouping, e.g. 1842 -> "1.842" / "1,842". */
export function formatNumber(value: number, lang: Lang, digits = 0): string {
  if (!Number.isFinite(value)) return translate(lang, 'common.notAvailable');
  return numberFormatter(lang, digits).format(value);
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const;

/**
 * Formats a byte amount with the largest sensible unit, one decimal for
 * readability ("13,3 GB") and two decimals below 10 ("2,84 MB").
 */
export function formatBytes(bytes: number | null | undefined, lang: Lang): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return translate(lang, 'common.notAvailable');
  }
  const sign = bytes < 0 ? '-' : '';
  let value = Math.abs(bytes);
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const unit = BYTE_UNITS[unitIndex] ?? 'B';
  if (unitIndex === 0) return `${sign}${formatNumber(value, lang, 0)} ${unit}`;
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${sign}${formatNumber(value, lang, digits)} ${unit}`;
}

/** Formats a fraction (0..1) as a percentage: 0.0065 -> "0,7%". */
export function formatPercent(fraction: number | null | undefined, lang: Lang, digits = 1): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) {
    return translate(lang, 'common.notAvailable');
  }
  const clamped = Math.max(0, Math.min(1, fraction));
  return `${numberFormatter(lang, digits).format(clamped * 100)}%`;
}

/** Formats a byte/sec value as a transfer speed: "12,4 MB/s". */
export function formatSpeed(bytesPerSecond: number | null | undefined, lang: Lang): string {
  const value = bytesPerSecond && Number.isFinite(bytesPerSecond) && bytesPerSecond > 0 ? bytesPerSecond : 0;
  return `${formatBytes(value, lang)}${translate(lang, 'unit.perSecond')}`;
}

/** Formats an ETA in seconds as "3 min 20 s" (or "—" when unknown). */
export function formatDuration(seconds: number | null | undefined, lang: Lang): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return translate(lang, 'common.notAvailable');
  }
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const hourUnit = translate(lang, 'unit.hour');
  const minuteUnit = translate(lang, 'unit.minute');
  const secondUnit = translate(lang, 'unit.second');
  if (hours > 0) {
    return `${formatNumber(hours, lang)} ${hourUnit} ${formatNumber(minutes, lang)} ${minuteUnit}`;
  }
  if (minutes > 0) {
    return secs > 0
      ? `${formatNumber(minutes, lang)} ${minuteUnit} ${formatNumber(secs, lang)} ${secondUnit}`
      : `${formatNumber(minutes, lang)} ${minuteUnit}`;
  }
  return `${formatNumber(secs, lang)} ${secondUnit}`;
}

function getDateFormatter(lang: Lang, key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const cacheKey = `${lang}:${key}`;
  let formatter = dateFormatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale(lang), options);
    dateFormatters.set(cacheKey, formatter);
  }
  return formatter;
}

/** "03 dic 2026" style date. */
export function formatDate(ts: number | null | undefined, lang: Lang): string {
  if (!ts || !Number.isFinite(ts)) return translate(lang, 'common.notAvailable');
  return getDateFormatter(lang, 'date', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ts));
}

/** "03 dic 2026, 18:05" style date and time. */
export function formatDateTime(ts: number | null | undefined, lang: Lang): string {
  if (!ts || !Number.isFinite(ts)) return translate(lang, 'common.notAvailable');
  return getDateFormatter(lang, 'datetime', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}

/** "18:05:42" style clock time, used by the log table. */
export function formatClock(ts: number | null | undefined, lang: Lang): string {
  if (!ts || !Number.isFinite(ts)) return translate(lang, 'common.notAvailable');
  return getDateFormatter(lang, 'clock', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(ts));
}

/** Relative time ("3 min fa", "2 giorni fa"), falling back to a date when old. */
export function formatRelative(ts: number | null | undefined, lang: Lang, now = Date.now()): string {
  if (!ts || !Number.isFinite(ts)) return translate(lang, 'common.never');
  let key = `${lang}:${lang}`;
  let formatter = relativeFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto', style: 'short' });
    relativeFormatters.set(key, formatter);
  }
  const diffSeconds = Math.round((ts - now) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 45) return translate(lang, 'common.now');
  if (abs < 3600) return formatter.format(Math.round(diffSeconds / 60), 'minute');
  if (abs < 86400) return formatter.format(Math.round(diffSeconds / 3600), 'hour');
  if (abs < 86400 * 30) return formatter.format(Math.round(diffSeconds / 86400), 'day');
  if (abs < 86400 * 365) return formatter.format(Math.round(diffSeconds / (86400 * 30)), 'month');
  return formatter.format(Math.round(diffSeconds / (86400 * 365)), 'year');
}

/** Formats a platform id with a friendly localised name when known. */
export function formatPlatform(platform: string, lang: Lang): string {
  if (platform === 'win32') return translate(lang, 'about.platform.win32');
  if (platform === 'darwin') return translate(lang, 'about.platform.darwin');
  if (platform === 'linux') return translate(lang, 'about.platform.linux');
  return platform || translate(lang, 'common.unknown');
}

/** Clamps a value into a range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
