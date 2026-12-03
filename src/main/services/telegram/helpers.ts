// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Pure helpers for the Telegram layer.
 *
 * This module deliberately has **no runtime imports**: it must stay usable from
 * unit tests without touching Telegram, Electron, sockets or the filesystem.
 * It contains the logic that is easy to get subtly wrong and that therefore
 * deserves direct test coverage: phone masking, GramJS error classification,
 * index captions, upload limits, deterministic avatar colours and log redaction.
 */

import type { AccountInfo } from '../../../shared/types';

const GIB = 1024 ** 3;

/**
 * Telegram documents a 2000 MiB limit for free accounts and 4000 MiB for
 * Premium accounts (and hard-caps messages at 2^31 / 2^32 bytes depending on
 * the reading). We stay safely below both interpretations:
 * 1.9 GiB = 2_040_109_465 B  < 2000 MiB = 2_097_152_000 B
 * 3.9 GiB = 4_187_593_113 B  < 4000 MiB = 4_194_304_000 B
 * The margin leaves room for protocol overhead and avoids an upload that fails
 * only after transferring several GiB.
 */
export const FREE_FILE_LIMIT_BYTES = Math.floor(1.9 * GIB);
export const PREMIUM_FILE_LIMIT_BYTES = Math.floor(3.9 * GIB);

/** Caption prefix used to tag index generations inside the drive channel. */
export const INDEX_CAPTION_PREFIX = 'SIDERALE_INDEX:';

/** Small curated palette used for account avatar fallbacks. */
export const AVATAR_PALETTE: readonly string[] = [
  '#2F6FED',
  '#7C4DFF',
  '#0FA3B1',
  '#E4572E',
  '#2E9E5B',
  '#C13584',
  '#F2A104',
  '#5A6B7B',
];

/** Stable account error/session codes emitted by the Telegram layer. */
export const TELEGRAM_ERROR_CODES = {
  noApiKey: 'E_NO_API_KEY',
  notAuthenticated: 'E_NOT_AUTHENTICATED',
  phoneInvalid: 'E_PHONE_INVALID',
  codeInvalid: 'E_CODE_INVALID',
  codeExpired: 'E_CODE_EXPIRED',
  passwordInvalid: 'E_PASSWORD_INVALID',
  passwordNeeded: 'E_PASSWORD_NEEDED',
  apiInvalid: 'E_API_INVALID',
  sessionExpired: 'E_SESSION_EXPIRED',
  network: 'E_NETWORK',
  floodWait: 'E_FLOOD_WAIT',
  unknown: 'E_UNKNOWN',
} as const;

export interface TelegramErrorInfo {
  /** Stable application code, see {@link TELEGRAM_ERROR_CODES}. */
  code: string;
  /** Short, redacted description safe to show/log (never contains secrets). */
  detail: string | null;
  /** Seconds requested by Telegram when this is a flood wait. */
  floodWaitSeconds: number | null;
}

export interface ParsedIndexCaption {
  generation: number;
  deviceId: string;
  updatedAt: number;
}

/** Structural view of `Api.User` so this module stays dependency free. */
export interface SelfUserLike {
  id: unknown;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  phone?: string | null;
  premium?: boolean | null;
  bot?: boolean | null;
}

/** Default GramJS device model when the user has not chosen a device name. */
export const DEFAULT_DEVICE_NAME = 'Siderale Drive';

/** Test-DC sign-up opt-in env flags (both must be "1"). */
export const TEST_SIGNUP_ENV = 'SIDERALE_TEST_SIGNUP';
export const TEST_DC_ENV = 'SIDERALE_TELEGRAM_TEST_DC';
/** Optional overrides for the forced test data-centre endpoint. */
export const TEST_DC_ID_ENV = 'SIDERALE_TEST_DC_ID';
export const TEST_DC_ADDRESS_ENV = 'SIDERALE_TEST_DC_ADDRESS';
export const TEST_DC_PORT_ENV = 'SIDERALE_TEST_DC_PORT';

/** Official Telegram test-DC endpoint defaults (test DC2). */
export const DEFAULT_TEST_DC: TestDataCenterConfig = { id: 2, address: '149.154.167.40', port: 443 };

export interface TestDataCenterConfig {
  id: number;
  address: string;
  port: number;
}

/**
 * Validates an explicit test-only data-centre override. Returns null when the
 * object is missing or malformed so the caller keeps the normal DC discovery.
 */
export function normalizeTestDataCenter(input: unknown): TestDataCenterConfig | null {
  if (input === null || typeof input !== 'object') return null;
  const candidate = input as { id?: unknown; address?: unknown; port?: unknown };
  const id = typeof candidate.id === 'number' ? Math.floor(candidate.id) : Number.NaN;
  if (!Number.isInteger(id) || id < 1 || id > 5) return null;
  const rawAddress = typeof candidate.address === 'string' ? candidate.address.trim() : '';
  if (!/^[0-9A-Za-z.:-]{1,253}$/.test(rawAddress)) return null;
  const port = typeof candidate.port === 'number' ? Math.floor(candidate.port) : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { id, address: rawAddress, port };
}

/**
 * Test-harness only: when `SIDERALE_TELEGRAM_TEST_DC=1`, builds the forced test
 * DC endpoint from `SIDERALE_TEST_DC_ID` / `_ADDRESS` / `_PORT` (defaults:
 * test DC2 at 149.154.167.40:443). Returns null in production or on malformed
 * explicit values.
 */
export function testDataCenterFromEnv(env: Record<string, string | undefined> = process.env): TestDataCenterConfig | null {
  if (env[TEST_DC_ENV] !== '1') return null;
  const idRaw = env[TEST_DC_ID_ENV];
  const addressRaw = env[TEST_DC_ADDRESS_ENV];
  const portRaw = env[TEST_DC_PORT_ENV];
  const id = idRaw === undefined || idRaw === '' ? DEFAULT_TEST_DC.id : Number.parseInt(idRaw, 10);
  const port = portRaw === undefined || portRaw === '' ? DEFAULT_TEST_DC.port : Number.parseInt(portRaw, 10);
  const address = addressRaw === undefined || addressRaw === '' ? DEFAULT_TEST_DC.address : addressRaw;
  return normalizeTestDataCenter({ id, address, port });
}

/**
 * True only when the test-DC harness explicitly opted into account creation:
 * `SIDERALE_TELEGRAM_TEST_DC=1` AND `SIDERALE_TEST_SIGNUP=1`. In every other
 * configuration `auth.authorizationSignUpRequired` maps to E_ACCOUNT_NOT_FOUND.
 */
export function testAccountSignUpAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env[TEST_DC_ENV] === '1' && env[TEST_SIGNUP_ENV] === '1';
}

/**
 * Sanitises the user-facing device name for the Telegram active-sessions list:
 * collapses whitespace, removes control characters, caps at 48 characters and
 * falls back to the product name. Never empty, never multiline.
 */
export function normalizeDeviceName(input: string | null | undefined): string {
  const cleaned = String(input ?? '')
    // Control characters become spaces so "PC\nWith\tTabs" -> "PC With Tabs".
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48)
    .trim();
  return cleaned.length > 0 ? cleaned : DEFAULT_DEVICE_NAME;
}

/** Masks a Telegram channel id before logging it (privacy-preserving marker). */
export function maskChannelId(channelId: string | null | undefined): string {
  const clean = String(channelId ?? '').trim();
  if (clean.length === 0) return '•••';
  if (clean.length <= 8) return `${clean.slice(0, 2)}${'•'.repeat(Math.max(2, clean.length - 4))}${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}${'•'.repeat(Math.max(3, clean.length - 8))}${clean.slice(-4)}`;
}

/** Returns the maximum size of a single Telegram message upload. */
export function fileLimitBytes(premium: boolean): number {
  return premium ? PREMIUM_FILE_LIMIT_BYTES : FREE_FILE_LIMIT_BYTES;
}

/**
 * Masks a phone number so that only the country prefix (2 digits) and the last
 * four digits remain visible. Never returns the full number, even for weird
 * inputs: at least two digits are always hidden and every visible digit group is
 * separated by bullets.
 */
export function maskPhone(input: string | null | undefined): string {
  if (!input) return '';
  const digits = input.replace(/\D/g, '');
  if (digits.length === 0) return '';
  if (digits.length < 9) {
    const tail = digits.slice(-2);
    return `+${'•'.repeat(Math.max(2, digits.length - 2))} ${tail}`;
  }
  const head = digits.slice(0, 2);
  const tail = digits.slice(-4);
  const middleLength = digits.length - head.length - tail.length;
  const groups: string[] = [];
  let left = middleLength;
  while (left > 0) {
    const take = Math.min(3, left);
    groups.push('•'.repeat(take));
    left -= take;
  }
  return `+${head} ${groups.join(' ')} ${tail}`;
}

/**
 * Normalises user input into an E.164-ish phone (`+` followed by 7-15 digits).
 * Returns null when the input cannot be a phone number at all.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  if (!/^[+\d\s().-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length < 7 || digits.length > 15) return null;
  if (digits.startsWith('0')) {
    // A leading zero (after 00 stripping) means a national number: unusable.
    return null;
  }
  // Official Telegram test-DC numbers (99966XYYYY) are dialled without the
  // international plus prefix, like the reference clients do.
  if (digits.startsWith('99966')) return digits;
  return `+${digits}`;
}

/** Builds the `tg://login?token=` URL that the QR code must encode. */
export function buildQrLoginUrl(token: Buffer): string {
  return `tg://login?token=${token.toString('base64url')}`;
}

/** Builds the caption that tags one index generation on the drive channel. */
export function buildIndexCaption(generation: number, deviceId: string, updatedAt: number): string {
  const gen = Math.max(0, Math.floor(Number.isFinite(generation) ? generation : 0));
  const ts = Math.max(0, Math.floor(Number.isFinite(updatedAt) ? updatedAt : 0));
  const safeDevice = deviceId.replace(/[^\w.-]+/g, '-').slice(0, 64) || 'unknown';
  return `${INDEX_CAPTION_PREFIX}${gen}:${safeDevice}:${ts}:`;
}

/** Parses an index caption; returns null for captions that are not indexes. */
export function parseIndexCaption(caption: string | null | undefined): ParsedIndexCaption | null {
  if (!caption || !caption.startsWith(INDEX_CAPTION_PREFIX)) return null;
  const parts = caption.slice(INDEX_CAPTION_PREFIX.length).split(':');
  if (parts.length < 3) return null;
  const generation = Number.parseInt(parts[0] ?? '', 10);
  const deviceId = parts[1] ?? '';
  const updatedAt = Number.parseInt(parts[2] ?? '', 10);
  if (!Number.isFinite(generation) || generation < 0) return null;
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return null;
  if (deviceId.length === 0) return null;
  return { generation, deviceId, updatedAt };
}

/** Deterministic avatar fallback colour derived from the stable account id. */
export function avatarColorFor(id: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index++) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length] ?? '#2F6FED';
}

function letters(value: string | null | undefined): string[] {
  if (!value) return [];
  return Array.from(value.trim()).filter((character) => /[\p{L}\p{N}]/u.test(character));
}

/** Two-letter avatar initials, unicode-safe. */
export function initialsFor(firstName?: string | null, lastName?: string | null, displayName?: string | null): string {
  const first = letters(firstName)[0];
  const last = letters(lastName)[0];
  if (first && last) return Array.from(`${first}${last}`.toUpperCase()).slice(0, 2).join('');
  if (first) return Array.from(first.toUpperCase()).slice(0, 2).join('');
  const words = (displayName ?? '')
    .split(/\s+/)
    .map((word) => letters(word)[0])
    .filter((character): character is string => Boolean(character));
  if (words.length === 0) return '?';
  return Array.from(words.slice(0, 2).join('').toUpperCase()).slice(0, 2).join('');
}

/** Converts a Telegram `long` (big-integer, native bigint, number or string) to a number. */
export function longToNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isFinite(asNumber) ? asNumber : 0;
  }
  if (typeof value === 'string') {
    const asNumber = Number(value);
    return Number.isFinite(asNumber) ? asNumber : 0;
  }
  if (value !== null && typeof value === 'object') {
    const candidate = value as { toJSNumber?: unknown; toString?: unknown };
    if (typeof candidate.toJSNumber === 'function') {
      const asNumber = (candidate.toJSNumber as () => unknown)();
      return typeof asNumber === 'number' && Number.isFinite(asNumber) ? asNumber : 0;
    }
    if (typeof candidate.toString === 'function') {
      const asNumber = Number(String(value));
      if (Number.isFinite(asNumber)) return asNumber;
    }
  }
  return 0;
}

/** Stable string form of a Telegram `long` id (never logs the raw value). */
export function idToString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (value !== null && typeof value === 'object') {
    const asString = String(value);
    if (asString && asString !== '[object Object]') return asString;
  }
  return '';
}

/** Builds the renderer-facing account info from a GramJS user object. */
export function buildAccountInfo(user: SelfUserLike): AccountInfo {
  const id = idToString(user.id);
  const firstName = (user.firstName ?? '').trim();
  const lastName = (user.lastName ?? '').trim();
  const username = (user.username ?? '').trim();
  const displayName = [firstName, lastName].filter((part) => part.length > 0).join(' ') || (username ? `@${username}` : 'Telegram user');
  const hasRealName = firstName.length > 0 || lastName.length > 0;
  let initials = '?';
  if (hasRealName) initials = initialsFor(firstName, lastName);
  else if (username.length > 0) initials = Array.from(username.toUpperCase()).slice(0, 2).join('');
  return {
    id,
    displayName,
    firstName,
    lastName: lastName.length > 0 ? lastName : undefined,
    username: username.length > 0 ? username : null,
    phoneMasked: maskPhone(user.phone),
    premium: user.premium === true,
    avatarColor: avatarColorFor(id),
    initials,
  };
}

function errorFields(error: unknown): Record<string, unknown> {
  return error !== null && typeof error === 'object' ? (error as Record<string, unknown>) : {};
}

/** Extracts the clean RPC error text (`errorMessage`) or the JS message. */
export function errorMessageOf(error: unknown): string {
  const fields = errorFields(error);
  const errorMessage = fields.errorMessage;
  if (typeof errorMessage === 'string' && errorMessage.length > 0) return errorMessage;
  const message = fields.message;
  if (typeof message === 'string' && message.length > 0) return message;
  if (typeof error === 'string') return error;
  return '';
}

/**
 * Redacts secrets from a log line. Phone numbers, API hashes, session strings,
 * QR data URLs and `key=value` secrets are replaced before anything is logged.
 */
export function scrubForLog(input: string): string {
  let out = String(input ?? '');
  out = out.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[data-url]');
  out = out.replace(/\b[a-f0-9]{32,}\b/gi, '[hex]');
  out = out.replace(/\b[A-Za-z0-9_-]{48,}={0,2}\b/g, '[token]');
  out = out.replace(
    /(api[_-]?hash|password|passphrase|session|token|phone_?code|phoneCodeHash)(\s*[:=]\s*)(\S+)/gi,
    '$1$2[redacted]',
  );
  out = out.replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, (match) => maskPhone(match) || '[number]');
  return out.length > 320 ? `${out.slice(0, 317)}...` : out;
}

/** Seconds requested by a FloodWaitError / FLOOD_WAIT_X RPC error, or null. */
export function extractFloodSeconds(error: unknown): number | null {
  const fields = errorFields(error);
  const code = fields.code;
  const seconds = fields.seconds;
  const text = errorMessageOf(error);
  const looksLikeFlood = code === 420 || /FLOOD/i.test(text) || (typeof seconds === 'number' && /wait/i.test(text));
  if (!looksLikeFlood) return null;
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
    return Math.max(1, Math.floor(seconds));
  }
  const match = /FLOOD(?:_[A-Z]+)?_WAIT_(\d+)/i.exec(text) ?? /(?:wait of|requires)\s+(\d+)\s+seconds?/i.exec(text);
  const parsed = match?.[1] ? Number.parseInt(match[1], 10) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return 60;
}

/** True for errors caused by losing the network connection rather than by the account. */
export function isNetworkError(error: unknown): boolean {
  const fields = errorFields(error);
  const code = typeof fields.code === 'string' ? fields.code.toUpperCase() : '';
  if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'ENETDOWN'].includes(code)) {
    return true;
  }
  const name = typeof fields.name === 'string' ? fields.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  const text = errorMessageOf(error);
  return /disconnected|not connected|CONNECTION_NOT_INITED|socket hang up|TIMEOUT|network|ECONNRESET|websocket|Cannot send requests/i.test(
    text,
  );
}

/** True when Telegram rejected the stored session (the vault must be cleared). */
export function isSessionExpiredError(error: unknown): boolean {
  const text = errorMessageOf(error).toUpperCase();
  return /AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|AUTH_KEY_DUPLICATED|AUTH_KEY_PERM_EMPTY|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED/.test(
    text,
  );
}

/** True when a document location must be re-fetched from its message. */
export function isFileReferenceExpiredError(error: unknown): boolean {
  return /FILE_REFERENCE_|FILEREF_UPGRADE_NEEDED/.test(errorMessageOf(error).toUpperCase());
}

/** New data-centre id for a FILE_MIGRATE_X error, or null. */
export function getFileMigrateDc(error: unknown): number | null {
  const fields = errorFields(error);
  const newDc = fields.newDc;
  if (typeof newDc === 'number' && Number.isFinite(newDc) && newDc > 0) return Math.floor(newDc);
  const match = /FILE_MIGRATE_(\d+)/i.exec(errorMessageOf(error));
  const parsed = match?.[1] ? Number.parseInt(match[1], 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Maps a GramJS/Telegram error to a stable application code. GramJS only has
 * typed classes for a handful of errors (FloodWait, FileMigrate, ...): every
 * other RPC failure is a generic `RPCError` whose `errorMessage` string is the
 * only reliable signal, so the mapping is text based on purpose.
 */
export function mapTelegramError(error: unknown): TelegramErrorInfo {
  const detailSource = errorMessageOf(error);
  const detail = detailSource.length > 0 ? scrubForLog(detailSource) : null;
  const text = detailSource.toUpperCase();
  // API_ID_PUBLISHED_FLOOD is a bad-credentials error, not a flood wait.
  if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD|API_ID_PERM/.test(text)) {
    return { code: TELEGRAM_ERROR_CODES.apiInvalid, detail, floodWaitSeconds: null };
  }
  const flood = extractFloodSeconds(error);
  if (flood !== null) return { code: TELEGRAM_ERROR_CODES.floodWait, detail, floodWaitSeconds: flood };
  if (/SESSION_PASSWORD_NEEDED/.test(text)) {
    return { code: TELEGRAM_ERROR_CODES.passwordNeeded, detail, floodWaitSeconds: null };
  }
  if (/PASSWORD_HASH_INVALID|PASSWORD_EMPTY/.test(text)) {
    return { code: TELEGRAM_ERROR_CODES.passwordInvalid, detail, floodWaitSeconds: null };
  }
  if (/PHONE_CODE_INVALID|PHONE_CODE_EMPTY|PHONE_CODE_HASH_EMPTY/.test(text)) {
    return { code: TELEGRAM_ERROR_CODES.codeInvalid, detail, floodWaitSeconds: null };
  }
  if (/PHONE_CODE_EXPIRED/.test(text)) {
    return { code: TELEGRAM_ERROR_CODES.codeExpired, detail, floodWaitSeconds: null };
  }
  if (/PHONE_NUMBER_INVALID|PHONE_NUMBER_BANNED|PHONE_NUMBER_FLOOD|PHONE_NUMBER_OCCUPIED/.test(text)) {
    return { code: TELEGRAM_ERROR_CODES.phoneInvalid, detail, floodWaitSeconds: null };
  }
  if (isSessionExpiredError(error)) {
    return { code: TELEGRAM_ERROR_CODES.sessionExpired, detail, floodWaitSeconds: null };
  }
  if (isNetworkError(error)) {
    return { code: TELEGRAM_ERROR_CODES.network, detail, floodWaitSeconds: null };
  }
  return { code: TELEGRAM_ERROR_CODES.unknown, detail, floodWaitSeconds: null };
}
