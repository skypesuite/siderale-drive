// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Small shared helpers for the Windows mount pipe: logging contract, drive
 * letter handling, human readable byte sizes and a structured mount error.
 *
 * This module must stay free of Electron imports so that it can be bundled and
 * exercised by plain Node test runs (see scripts/test-mount.mjs).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

/**
 * Minimal logging interface. It is structurally compatible with the app
 * `Logger` in src/main/services/logger.ts (which has the same method shape),
 * but only `debug` is required so tests can pass a tiny stub.
 */
export interface MountLogger {
  debug(scope: string, message: string): void;
  info?(scope: string, message: string): void;
  warn?(scope: string, message: string): void;
  error?(scope: string, message: string, error?: unknown): void;
}

export const noopLogger: MountLogger = {
  debug: () => undefined,
};

export function logInfo(logger: MountLogger, scope: string, message: string): void {
  logger.info?.(scope, message);
}

export function logWarn(logger: MountLogger, scope: string, message: string): void {
  logger.warn?.(scope, message);
}

export function logError(logger: MountLogger, scope: string, message: string, error?: unknown): void {
  logger.error?.(scope, message, error);
}

/**
 * Structured error raised by the mount layer. `code` is a stable machine
 * readable error code (surfaced as DriveStatus.errorCode) and `detail` may hold
 * a short human readable explanation. Tokens must never end up in either field.
 */
export class MountError extends Error {
  readonly code: string;
  readonly detail: string | null;

  constructor(code: string, message: string, detail?: string | null) {
    super(message);
    this.name = 'MountError';
    this.code = code;
    this.detail = detail ?? null;
  }
}

export function isMountError(value: unknown): value is MountError {
  return value instanceof MountError;
}

/** Normalises `s`, `S:`, `s:\` into `S:` (always upper case with a colon). */
export function normalizeDriveLetter(value: string): string | null {
  if (typeof value !== 'string') return null;
  const match = /^([A-Za-z]):?$/.exec(value.trim());
  if (!match) return null;
  const letter = match[1];
  if (!letter) return null;
  return `${letter.toUpperCase()}:`;
}

/** The system drive (usually C:) may never be used as mount target. */
export function isSystemDriveLetter(letter: string): boolean {
  const normalized = normalizeDriveLetter(letter);
  if (!normalized) return false;
  const system = normalizeDriveLetter(process.env.SystemDrive ?? 'C:');
  const windows = normalizeDriveLetter(process.env.windir?.slice(0, 2) ?? 'C:');
  return normalized === system || normalized === windows;
}

/** Best effort scan of A:..Z: using fs.existsSync; never throws. */
export function listUsedDriveLetters(): string[] {
  const used: string[] = [];
  for (let code = 65; code <= 90; code += 1) {
    const letter = `${String.fromCharCode(code)}:`;
    try {
      if (fs.existsSync(`${letter}\\`)) used.push(letter);
    } catch {
      /* unreadable drive - treat as free, rclone will report a real error */
    }
  }
  return used;
}

/**
 * True when the drive letter can be mounted. A letter that currently has a
 * visible root counts as taken. The system drive is always taken.
 */
export function isDriveLetterFree(letter: string): boolean {
  const normalized = normalizeDriveLetter(letter);
  if (!normalized) return false;
  if (isSystemDriveLetter(normalized)) return false;
  return !listUsedDriveLetters().includes(normalized);
}

/**
 * Formats a byte budget for rclone's `SizeSuffix` flags (`--vfs-cache-max-size`).
 * rclone uses binary multipliers for the K/M/G/T suffixes. Returns "off" when
 * no positive budget is supplied.
 */
export function formatRcloneSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'off';
  const units: ReadonlyArray<readonly [string, number]> = [
    ['P', 1024 ** 5],
    ['T', 1024 ** 4],
    ['G', 1024 ** 3],
    ['M', 1024 ** 2],
    ['K', 1024],
  ];
  for (const [suffix, factor] of units) {
    if (bytes >= factor) {
      return `${Math.ceil(bytes / factor)}${suffix}`;
    }
  }
  return '1M';
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/** Strips a trailing colon/backslash so `S:` may be compared with `S:\`. */
export function driveRoot(letter: string): string {
  const normalized = normalizeDriveLetter(letter) ?? 'S:';
  return `${normalized}\\`;
}

const DEFAULT_MAX_CAPTURED_OUTPUT = 64 * 1024;

export interface CommandResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** Raw bytes, needed for binary output such as `rclone cat`. */
  stdoutBytes: Buffer;
  stderrBytes: Buffer;
}

/**
 * Runs a child process and captures its output. No shell is involved, so
 * arguments are never re-quoted. A timeout kills the process and rejects.
 */
export async function runCommand(
  command: string,
  args: string[],
  options: { timeoutMs?: number; maxOutputBytes?: number } = {},
): Promise<CommandResult> {
  const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_CAPTURED_OUTPUT;
  return new Promise<CommandResult>((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      reject(error);
      return;
    }
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytesTotal = 0;
    let stderrBytesTotal = 0;
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const cleanup = (): void => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBytesTotal >= maxOutput) return;
      stdoutChunks.push(chunk);
      stdoutBytesTotal += chunk.length;
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBytesTotal >= maxOutput) return;
      stderrChunks.push(chunk);
      stderrBytesTotal += chunk.length;
    });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    });
    child.once('close', (code, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      const stdoutBytes = Buffer.concat(stdoutChunks);
      const stderrBytes = Buffer.concat(stderrChunks);
      resolve({
        code,
        signal,
        stdout: stdoutBytes.toString('utf8'),
        stderr: stderrBytes.toString('utf8'),
        stdoutBytes,
        stderrBytes,
      });
    });
    if (options.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          child.kill();
        } catch {
          /* ignore */
        }
        reject(new MountError('E_TIMEOUT', `${command} timed out`, args.slice(0, 2).join(' ')));
      }, options.timeoutMs);
      timer.unref?.();
    }
  });
}
