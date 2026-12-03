// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogRecord {
  id: number;
  ts: number;
  level: LogLevel;
  scope: string;
  message: string;
}

const MAX_MEMORY_ENTRIES = 2000;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Marker written once the 1.1.0 privacy migration wiped the legacy log files. */
export const LOG_PRIVACY_MARKER = '.privacy-110';
/** Persistent local salt used to derive stable, non-reversible anonymous ids. */
export const LOG_SALT_FILE = '.log-salt';
export const LOG_PRIVACY_VERSION = '1.1.0';

const URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;
const DATA_URL_RE = /\bdata:[^\s"'<>]+/gi;
const WINDOWS_ABS_PATH_RE = /\b[A-Za-z]:[\\/][^\s"'<>|,;]*/g;
const UNC_PATH_RE = /\\\\[^\s"'<>|,;]+/g;
const LEANING_BACKSLASH_PATH_RE = /(^|[\s"'(\[=])(\\[\w .()@%+\-\\]+)/g;
const POSIX_PATH_RE = /(^|[\s"'(\[=,:;])((?:\/(?!\/))[\w.~@%+\-]+(?:\/[\w.~@%+\-]+)*)/g;
const FILE_TOKEN_RE = /(?<![\w.-])([A-Za-z][\w .'()-]{0,100}?\.[A-Za-z0-9]{1,8})(?![\w])/g;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_HEX_RE = /\b[0-9a-f]{32,}\b/gi;
const BLOB_RE = /\b[A-Za-z0-9+/=_-]{64,}\b/g;

function anonymous(anonId: ((token: string) => string) | null, token: string): string {
  if (!anonId) return 'anon-unknown';
  try {
    return `anon-${anonId(token)}`;
  } catch {
    return 'anon-unknown';
  }
}

/**
 * Central privacy redaction for every log line (memory, UI, on-disk file and
 * export all go through this). It removes:
 *  - URLs and data URLs (tokens in query strings / QR payloads);
 *  - Windows (drive letter, UNC, backslash) and POSIX paths, including virtual
 *    Siderale paths such as "/Foto/estate.jpg", so file and folder *names* that
 *    appear inside a path never reach the log;
 *  - bare file-name tokens that carry an extension ("report.pdf");
 *  - UUIDs / long hashes, replaced by a stable salted anonymous id;
 *  - long secret-like blobs (base64 sessions), phone numbers, api tokens.
 * When `anonId` is provided (the Logger instance does) ids are anonymized
 * deterministically with a local salt, otherwise they are fully redacted.
 */
export function redact(input: string, anonId?: (token: string) => string): string {
  if (!input) return '';
  const anon = anonId ?? null;
  let out = String(input);
  out = out.replace(URL_RE, '[redacted-url]');
  out = out.replace(DATA_URL_RE, '[redacted-data]');
  out = out.replace(WINDOWS_ABS_PATH_RE, '[redacted-path]');
  out = out.replace(UNC_PATH_RE, '[redacted-path]');
  out = out.replace(LEANING_BACKSLASH_PATH_RE, '$1[redacted-path]');
  out = out.replace(POSIX_PATH_RE, (_m, prefix: string) => `${prefix}[redacted-path]`);
  out = out.replace(FILE_TOKEN_RE, '[redacted-file]');
  out = out.replace(UUID_RE, (match) => anonymous(anon, match));
  out = out.replace(LONG_HEX_RE, (match) => anonymous(anon, match));
  out = out.replace(BLOB_RE, '[redacted-secret]');
  // Phone-like sequences: spaces, parentheses and dashes are allowed, dots are
  // not (otherwise version strings such as "2.2.26323" would be masked too).
  out = out.replace(/(?:\+?\d[\d\s()-]{7,}\d)/g, (m) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length < 8) return m;
    return `+${digits.slice(0, 2)}${'•'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
  });
  out = out.replace(/(api_hash|apiHash|token|passphrase|password)(["']?\s*[:=]\s*["']?)([^\s"',]+)/gi, '$1$2[redacted]');
  return out;
}

function loadOrCreateSalt(dataDir: string): string {
  const file = path.join(dataDir, LOG_SALT_FILE);
  try {
    if (fs.existsSync(file)) {
      const existing = fs.readFileSync(file, 'utf8').trim();
      if (/^[0-9a-f]{16,}$/i.test(existing)) return existing.toLowerCase();
    }
    const salt = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, `${salt}\n`, { encoding: 'utf8', mode: 0o600 });
    return salt;
  } catch {
    // A read-only data dir must not break logging; fall back to a per-process
    // salt (ids stay non-reversible for this run, just not stable across runs).
    return crypto.randomBytes(32).toString('hex');
  }
}

export class Logger {
  private readonly entries: LogRecord[] = [];
  private nextId = 1;
  private readonly listeners = new Set<(entry: LogRecord) => void>();
  private stream: fs.WriteStream | null = null;
  private streamDay = '';
  private readonly dataDir: string;
  private readonly salt: string;

  constructor(
    private readonly logsDir: string,
    options?: { dataDir?: string },
  ) {
    fs.mkdirSync(this.logsDir, { recursive: true });
    this.dataDir = options?.dataDir ?? path.dirname(path.resolve(this.logsDir));
    this.salt = loadOrCreateSalt(this.dataDir);
    this.migratePrivacy110();
    this.rotateIfNeeded();
  }

  /** Stable anonymous id: first 8 hex chars of sha256(local salt + token). */
  anonId(token: string): string {
    return crypto.createHash('sha256').update(this.salt).update('\u0000').update(String(token)).digest('hex').slice(0, 8);
  }

  /** Alias used by the storage engine to write anonymous node references in logs. */
  anon(token: string): string {
    return `anon-${this.anonId(token)}`;
  }

  /**
   * One-time 1.1.0 migration: the logs written by 1.0.x may contain file names
   * and paths, so they are deleted (never parsed nor rewritten) before the new
   * session starts writing. The marker prevents repeating it on every start.
   */
  private migratePrivacy110(): void {
    const marker = path.join(this.logsDir, LOG_PRIVACY_MARKER);
    try {
      if (fs.existsSync(marker)) return;
    } catch {
      /* continue with migration */
    }
    this.deleteLogFiles();
    this.entries.length = 0;
    try {
      fs.writeFileSync(marker, `${JSON.stringify({ version: LOG_PRIVACY_VERSION, migratedAt: new Date().toISOString() })}\n`, {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      /* marker is best effort: worst case we retry next start */
    }
  }

  /** Deletes every log file produced by the app (daily logs, rotations, exports, crash log). */
  private deleteLogFiles(): void {
    try {
      for (const name of fs.readdirSync(this.logsDir)) {
        if (!name.startsWith('siderale-') && name !== 'crash.log') continue;
        try {
          fs.unlinkSync(path.join(this.logsDir, name));
        } catch {
          /* file open/locked: best effort */
        }
      }
    } catch {
      /* ignore */
    }
  }

  private rotateIfNeeded(): void {
    const day = new Date().toISOString().slice(0, 10);
    if (this.stream && this.streamDay === day) return;
    this.stream?.end();
    this.streamDay = day;
    const file = path.join(this.logsDir, `siderale-${day}.log`);
    try {
      const stat = fs.existsSync(file) ? fs.statSync(file) : null;
      if (stat && stat.size > MAX_FILE_BYTES) {
        fs.renameSync(file, `${file}.1`);
      }
    } catch {
      /* non fatal */
    }
    this.stream = fs.createWriteStream(file, { flags: 'a', encoding: 'utf8' });
  }

  private write(level: LogLevel, scope: string, message: string): void {
    const entry: LogRecord = {
      id: this.nextId++,
      ts: Date.now(),
      level,
      scope,
      message: redact(message, (token) => this.anonId(token)),
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_MEMORY_ENTRIES) this.entries.splice(0, this.entries.length - MAX_MEMORY_ENTRIES);
    for (const listener of this.listeners) {
      try {
        listener(entry);
      } catch {
        /* ignore listener errors */
      }
    }
    try {
      this.rotateIfNeeded();
      this.stream?.write(`${new Date(entry.ts).toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${entry.message}\n`);
    } catch {
      /* logging must never crash the app */
    }
    if (level === 'error' || level === 'warn') {
      // eslint-disable-next-line no-console
      console[level === 'error' ? 'error' : 'warn'](`[${scope}] ${entry.message}`);
    }
  }

  debug(scope: string, message: string): void {
    this.write('debug', scope, message);
  }
  info(scope: string, message: string): void {
    this.write('info', scope, message);
  }
  warn(scope: string, message: string): void {
    this.write('warn', scope, message);
  }
  error(scope: string, message: string, error?: unknown): void {
    const detail = error instanceof Error ? `${error.message}${error.stack ? `\n${error.stack}` : ''}` : error ? String(error) : '';
    this.write('error', scope, detail ? `${message}: ${detail}` : message);
  }

  list(filter?: { level?: string; search?: string }): LogRecord[] {
    let out = [...this.entries].reverse();
    if (filter?.level && filter.level !== 'all') {
      out = out.filter((e) => e.level === filter.level);
    }
    if (filter?.search) {
      const q = filter.search.toLowerCase();
      out = out.filter((e) => e.message.toLowerCase().includes(q) || e.scope.toLowerCase().includes(q));
    }
    return out;
  }

  /** Clears the in-memory log only (legacy `logs:clear`). */
  clear(): void {
    this.entries.length = 0;
  }

  private async closeStream(): Promise<void> {
    const stream = this.stream;
    this.stream = null;
    if (!stream) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      stream.once('error', done);
      stream.end(done);
    });
  }

  /**
   * 1.1.0 "Cancella registro e cronologia": wipes memory, closes and deletes
   * the on-disk log files. Transfer history is cleared by the backend on top of
   * this; queued remote deletions and the index are intentionally untouched.
   */
  async clearAll(): Promise<void> {
    this.entries.length = 0;
    await this.closeStream();
    this.deleteLogFiles();
    this.streamDay = '';
    // Do not recreate an empty file here: it is created lazily by the next log
    // entry (via rotateIfNeeded), so after clearAll the logs folder is clean.
  }

  exportTo(file: string): string {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const lines = this.entries.map(
      (e) => `${new Date(e.ts).toISOString()} ${e.level.toUpperCase().padEnd(5)} [${e.scope}] ${e.message}`,
    );
    fs.writeFileSync(file, lines.join('\n'), 'utf8');
    return file;
  }

  onEntry(listener: (entry: LogRecord) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get directory(): string {
    return this.logsDir;
  }

  /** Data directory that owns the anonymization salt (parent of the logs dir). */
  get baseDir(): string {
    return this.dataDir;
  }

  close(): void {
    this.stream?.end();
    this.stream = null;
  }
}

export function appDataDir(): string {
  const portable = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portable) return path.join(portable, 'SideraleDriveData');
  return app.getPath('userData');
}
