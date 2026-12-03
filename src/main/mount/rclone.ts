// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * rclone integration for Siderale Drive.
 *
 * The bundled rclone.exe (MIT, v1.76.0) is the component that turns our local
 * WebDAV endpoint into a real Windows drive letter through WinFsp. This module
 * owns everything around that process:
 *
 *  - locating and versioning the binary (packaged / dev / env override),
 *  - `rclone obscure` and the isolated rclone.conf (one `siderale` remote),
 *  - building the exact `rclone mount` command line,
 *  - spawning it, detecting early failures, waiting for the drive to appear,
 *  - stopping the whole process tree (taskkill fallback).
 *
 * No Electron imports: this module is bundled for the main process but is also
 * imported by the plain Node test harness (scripts/test-mount.mjs).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MountError, delay, isDriveLetterFree, normalizeDriveLetter, runCommand } from './common';
import type { MountLogger } from './common';

export const RCLONE_REMOTE_NAME = 'siderale';
export const RCLONE_REMOTE_SPEC = `${RCLONE_REMOTE_NAME}:`;
export const RCLONE_VOLUME_NAME = 'Siderale Drive';
export const RCLONE_VENDOR = 'other';
export const RCLONE_BASIC_USER = 'siderale';

const MAX_CAPTURED_OUTPUT = 64 * 1024;
const MAX_LOG_TAIL_BYTES = 32 * 1024;
const DEFAULT_READY_TIMEOUT_MS = 45 * 1000;
const DEFAULT_POLL_INTERVAL_MS = 250;
const DEFAULT_STOP_TIMEOUT_MS = 10 * 1000;

export interface RcloneLocationOptions {
  /** Explicit executable path (wins over everything else). */
  rclonePath?: string;
  /** Packaging root containing `rclone/rclone.exe` (Electron resources dir). */
  resourcesPath?: string;
  /** Development checkout root containing `vendor/rclone/rclone.exe`. */
  rootDir?: string;
}

export interface RcloneBinaryInfo {
  path: string;
  source: 'explicit' | 'env' | 'resources' | 'root' | 'cwd';
}

function isFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function packageRoots(options: RcloneLocationOptions): string[] {
  const roots: string[] = [];
  if (options.rootDir) roots.push(options.rootDir);
  if (process.env.SIDERALE_APP_ROOT) roots.push(process.env.SIDERALE_APP_ROOT);
  if (options.resourcesPath) roots.push(options.resourcesPath);
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (typeof resources === 'string' && resources.length > 0) roots.push(resources);
  try {
    // `__dirname` exists in the bundled CommonJS main process; it is absent in
    // the ESM test bundle, where `typeof` yields "undefined" instead of throwing.
    const dirname = typeof __dirname === 'string' ? __dirname : '';
    if (dirname.length > 0) {
      roots.push(path.resolve(dirname, '..', '..'));
      roots.push(path.resolve(dirname, '..'));
    }
  } catch {
    /* ignore: ESM bundles have no __dirname */
  }
  roots.push(process.cwd());
  return roots;
}

/** Locates the bundled rclone.exe. Throws MountError('E_RCLONE_MISSING'). */
export function resolveRclonePath(options: RcloneLocationOptions = {}): RcloneBinaryInfo {
  const explicit = options.rclonePath ?? process.env.SIDERALE_RCLONE;
  if (explicit && explicit.trim().length > 0) {
    const candidate = path.resolve(explicit.trim());
    if (isFile(candidate)) {
      return { path: candidate, source: options.rclonePath ? 'explicit' : 'env' };
    }
    throw new MountError(
      'E_RCLONE_MISSING',
      'The configured rclone executable does not exist',
      `SIDERALE_RCLONE=${explicit}`,
    );
  }
  for (const root of packageRoots(options)) {
    const candidate = path.join(root, 'rclone', 'rclone.exe');
    if (isFile(candidate)) {
      const isResources = options.resourcesPath === root || root === (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
      return { path: candidate, source: isResources ? 'resources' : 'root' };
    }
    const devCandidate = path.join(root, 'vendor', 'rclone', 'rclone.exe');
    if (isFile(devCandidate)) return { path: devCandidate, source: 'root' };
  }
  throw new MountError(
    'E_RCLONE_MISSING',
    'The bundled rclone.exe could not be found',
    'Expected resources/rclone/rclone.exe (packaged) or vendor/rclone/rclone.exe (development)',
  );
}

export interface RcloneMountPaths {
  /** Directory that stores the generated config, logs and VFS cache. */
  mountDir: string;
  configPath: string;
  logFile: string;
  vfsCacheDir: string;
}

/** Creates (idempotently) the isolated rclone directory layout under dataDir/mount. */
export function prepareMountDirectories(dataDir: string): RcloneMountPaths {
  const mountDir = path.join(dataDir, 'mount');
  const vfsCacheDir = path.join(mountDir, 'staging');
  fs.mkdirSync(mountDir, { recursive: true });
  fs.mkdirSync(vfsCacheDir, { recursive: true });
  return {
    mountDir,
    configPath: path.join(mountDir, 'rclone.conf'),
    logFile: path.join(mountDir, 'rclone.log'),
    vfsCacheDir,
  };
}

/** Reads `rclone version` and returns the version string, e.g. "1.76.0". */
export async function readRcloneVersion(rclonePath: string): Promise<string | null> {
  try {
    const result = await runCommand(rclonePath, ['version'], { timeoutMs: 15_000 });
    if (result.code !== 0) return null;
    const match = /^rclone v([0-9][^\s]*)/m.exec(result.stdout);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Obscures the capability token with `rclone obscure` so it can be written to
 * the isolated rclone.conf. rclone only "obscures" (reversible) - it never
 * leaves this machine and the token is rotated on every mount anyway.
 */
export async function obscureToken(rclonePath: string, token: string): Promise<string> {
  if (!token || token.length < 8) throw new MountError('E_RCLONE_OBSCURE', 'Refusing to obscure an empty token');
  const result = await runCommand(rclonePath, ['obscure', token], { timeoutMs: 20_000 });
  if (result.code !== 0) {
    throw new MountError(
      'E_RCLONE_OBSCURE',
      'rclone obscure failed',
      result.stderr.trim().split(/\r?\n/).slice(-3).join(' '),
    );
  }
  const obscured = result.stdout.trim();
  if (obscured.length === 0 || /\s/.test(obscured)) {
    throw new MountError('E_RCLONE_OBSCURE', 'rclone obscure returned an invalid value');
  }
  return obscured;
}

export interface RcloneRemoteSettings {
  /** Full WebDAV base URL including the capability token and a trailing slash. */
  url: string;
  /** Obscured token (output of `rclone obscure`). */
  obscuredPass: string;
  user?: string;
  vendor?: string;
}

/** Renders the isolated rclone.conf contents with a single `siderale` remote. */
export function buildRcloneConfig(settings: RcloneRemoteSettings): string {
  const url = settings.url.endsWith('/') ? settings.url : `${settings.url}/`;
  const lines = [
    `[${RCLONE_REMOTE_NAME}]`,
    'type = webdav',
    `url = ${url}`,
    `vendor = ${settings.vendor ?? RCLONE_VENDOR}`,
    `user = ${settings.user ?? RCLONE_BASIC_USER}`,
    `pass = ${settings.obscuredPass}`,
    '',
  ];
  return lines.join('\n');
}

/** Writes the config atomically with restrictive permissions. */
export async function writeRcloneConfig(configPath: string, contents: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(configPath), { recursive: true });
  const tempPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.promises.writeFile(tempPath, contents, { encoding: 'utf8', mode: 0o600 });
    await fs.promises.rename(tempPath, configPath);
    try {
      await fs.promises.chmod(configPath, 0o600);
    } catch {
      /* Windows may ignore POSIX modes; the file lives in the per-user data dir */
    }
  } catch (error) {
    await fs.promises.rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export interface RcloneMountSpec {
  /** Drive letter such as "S:" or "S". */
  letter: string;
  configPath: string;
  vfsCacheDir: string;
  /** rclone size suffix, e.g. "10G" (see formatRcloneSize). */
  vfsCacheMaxSize: string;
  logFile: string;
  volName?: string;
}

/**
 * Builds the exact `rclone mount` argument list used by Siderale Drive.
 * Exported so tests can assert the flag set without needing WinFsp.
 */
export function buildMountArgs(spec: RcloneMountSpec): string[] {
  const letter = normalizeDriveLetter(spec.letter);
  if (!letter) throw new MountError('E_INVALID_LETTER', `Invalid drive letter: ${spec.letter}`);
  return [
    'mount',
    RCLONE_REMOTE_SPEC,
    letter,
    '--config',
    spec.configPath,
    '--volname',
    spec.volName ?? RCLONE_VOLUME_NAME,
    '--vfs-cache-mode',
    'full',
    '--vfs-cache-max-size',
    spec.vfsCacheMaxSize,
    '--vfs-cache-max-age',
    '24h',
    '--dir-cache-time',
    '30s',
    '--poll-interval',
    '0',
    '--no-console',
    '--log-file',
    spec.logFile,
    '--log-level',
    'INFO',
    '--file-perms',
    '0666',
    '--dir-perms',
    '0777',
    '--cache-dir',
    spec.vfsCacheDir,
  ];
}

function readLogTail(logFile: string, maxBytes = MAX_LOG_TAIL_BYTES): string {
  try {
    const stat = fs.statSync(logFile);
    if (!stat.isFile()) return '';
    const start = Math.max(0, stat.size - maxBytes);
    const fd = fs.openSync(logFile, 'r');
    try {
      const buffer = Buffer.alloc(Math.min(maxBytes, stat.size - start));
      fs.readSync(fd, buffer, 0, buffer.length, start);
      return buffer.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

function classifyMountFailure(logText: string, exitCode: number | null): MountError {
  const text = logText.toLowerCase();
  if (text.includes('winfsp') || text.includes('winfsp-x64') || text.includes('fuse')) {
    return new MountError(
      'E_DRIVER_MISSING',
      'The WinFsp driver is required to mount the drive',
      'rclone reported a WinFsp/FUSE error',
    );
  }
  if (text.includes('access is denied') || text.includes('requires administrator') || text.includes('privilege')) {
    return new MountError('E_PERMISSION', 'Windows denied the mount operation', `rclone exit code ${String(exitCode)}`);
  }
  if (text.includes('is in use') || text.includes('already in use') || text.includes('drive letter')) {
    return new MountError('E_LETTER_IN_USE', 'The drive letter is already in use', `rclone exit code ${String(exitCode)}`);
  }
  if (text.includes('config') && (text.includes('not found') || text.includes('error while loading'))) {
    return new MountError('E_RCLONE_CONFIG', 'rclone rejected the generated configuration', `rclone exit code ${String(exitCode)}`);
  }
  return new MountError(
    'E_MOUNT_FAILED',
    'rclone mount failed to start',
    `exit code ${String(exitCode)}; ${logText.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 500)}`,
  );
}

export type RcloneMountEvent = { level: 'info' | 'warn' | 'error'; message: string };

export interface RcloneMountHandle {
  readonly pid: number | null;
  readonly letter: string;
  readonly logFile: string;
  readonly running: boolean;
  readonly exitCode: number | null;
  /** Stops the rclone process tree. Safe to call multiple times. */
  stop(): Promise<{ stopped: boolean; forced: boolean }>;
  tailLog(maxBytes?: number): string;
  onLog(listener: (event: RcloneMountEvent) => void): () => void;
}

export interface StartMountOptions extends RcloneMountSpec {
  rclonePath?: string;
  logger?: MountLogger;
  /** How long to wait for the drive letter to appear (default 45s). */
  readinessTimeoutMs?: number;
  /** Poll interval while waiting for the drive (default 250ms). */
  pollIntervalMs?: number;
  /** Additional rclone arguments appended after the canonical set (diagnostics only). */
  extraArgs?: string[];
}

class RcloneMountHandleImpl implements RcloneMountHandle {
  readonly letter: string;
  readonly logFile: string;
  private readonly child: ChildProcess;
  private readonly logger: MountLogger;
  private readonly listeners = new Set<(event: RcloneMountEvent) => void>();
  private readonly startedAt = Date.now();
  private exited = false;
  private exitCodeValue: number | null = null;
  private stderrTail = '';
  private stopping = false;

  constructor(child: ChildProcess, letter: string, logFile: string, logger: MountLogger) {
    this.child = child;
    this.letter = letter;
    this.logFile = logFile;
    this.logger = logger;
    child.stdout?.on('data', (chunk: Buffer) => this.capture(chunk));
    child.stderr?.on('data', (chunk: Buffer) => this.capture(chunk));
    child.once('exit', (code) => {
      this.exited = true;
      this.exitCodeValue = code;
      if (!this.stopping) {
        this.emit({ level: 'error', message: `rclone exited unexpectedly (code ${String(code)})` });
      }
    });
    child.once('error', (error) => {
      this.exited = true;
      this.emit({ level: 'error', message: `rclone process error: ${error.message}` });
    });
  }

  private capture(chunk: Buffer): void {
    this.stderrTail += chunk.toString('utf8');
    if (this.stderrTail.length > MAX_CAPTURED_OUTPUT) {
      this.stderrTail = this.stderrTail.slice(-MAX_CAPTURED_OUTPUT);
    }
  }

  private emit(event: RcloneMountEvent): void {
    try {
      if (event.level === 'error') this.logger.error?.('mount:rclone', event.message);
      else if (event.level === 'warn') this.logger.warn?.('mount:rclone', event.message);
      else this.logger.info?.('mount:rclone', event.message);
    } catch {
      /* logging must never throw */
    }
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        /* ignore listener failures */
      }
    }
  }

  get pid(): number | null {
    return this.child.pid ?? null;
  }

  get running(): boolean {
    return !this.exited;
  }

  get exitCode(): number | null {
    return this.exitCodeValue;
  }

  get runtimeMs(): number {
    return Date.now() - this.startedAt;
  }

  tailLog(maxBytes?: number): string {
    const fromFile = readLogTail(this.logFile, maxBytes);
    return fromFile.length > 0 ? fromFile : this.stderrTail.slice(-(maxBytes ?? MAX_LOG_TAIL_BYTES));
  }

  onLog(listener: (event: RcloneMountEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async stop(): Promise<{ stopped: boolean; forced: boolean }> {
    if (!this.child.pid) return { stopped: true, forced: false };
    if (this.exited) return { stopped: true, forced: false };
    this.stopping = true;
    try {
      this.child.kill();
    } catch {
      /* fall through to taskkill */
    }
    let exited = await this.waitForExit(5000);
    if (exited) return { stopped: true, forced: false };

    if (process.platform === 'win32' && this.child.pid) {
      this.logger.debug?.('mount:rclone', `Force killing rclone process tree (pid=${this.child.pid})`);
      await runCommand('taskkill', ['/PID', String(this.child.pid), '/T', '/F'], { timeoutMs: 15_000 }).catch(
        () => undefined,
      );
    } else {
      try {
        process.kill(this.child.pid, 'SIGKILL');
      } catch {
        /* ignore */
      }
    }
    exited = await this.waitForExit(5000);
    if (exited) return { stopped: true, forced: true };
    return { stopped: false, forced: true };
  }

  private waitForExit(timeoutMs: number): Promise<boolean> {
    if (this.exited) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean): void => {
        if (settled) return;
        settled = true;
        this.child.off('exit', onExit);
        clearTimeout(timer);
        resolve(value);
      };
      const onExit = (): void => finish(true);
      this.child.once('exit', onExit);
      const timer = setTimeout(() => finish(false), timeoutMs);
      timer.unref?.();
    });
  }
}

/** Waits until the drive root is visible. Returns true when it appears. */
export async function waitForDrive(letter: string, timeoutMs: number, pollIntervalMs = DEFAULT_POLL_INTERVAL_MS): Promise<boolean> {
  const normalized = normalizeDriveLetter(letter);
  if (!normalized) return false;
  const root = `${normalized}\\`;
  const deadline = Date.now() + Math.max(0, timeoutMs);
  for (;;) {
    try {
      if (fs.existsSync(root)) return true;
    } catch {
      /* transient: keep polling */
    }
    if (Date.now() >= deadline) return false;
    await delay(pollIntervalMs);
  }
}

/** Waits until the drive root disappears (used to verify a clean unmount). */
export async function waitForDriveGone(letter: string, timeoutMs: number, pollIntervalMs = DEFAULT_POLL_INTERVAL_MS): Promise<boolean> {
  const normalized = normalizeDriveLetter(letter);
  if (!normalized) return true;
  const root = `${normalized}\\`;
  const deadline = Date.now() + Math.max(0, timeoutMs);
  for (;;) {
    try {
      if (!fs.existsSync(root)) return true;
    } catch {
      return true;
    }
    if (Date.now() >= deadline) return false;
    await delay(pollIntervalMs);
  }
}

/**
 * Spawns `rclone mount` and waits until the drive letter becomes visible.
 *
 * On failure the child process is always cleaned up before the structured
 * MountError is thrown (E_DRIVER_MISSING / E_LETTER_IN_USE / E_MOUNT_FAILED /
 * E_MOUNT_TIMEOUT / E_RCLONE_MISSING).
 */
export async function startMount(options: StartMountOptions): Promise<RcloneMountHandle> {
  const letter = normalizeDriveLetter(options.letter);
  if (!letter) throw new MountError('E_INVALID_LETTER', `Invalid drive letter: ${options.letter}`);
  if (!isDriveLetterFree(letter)) {
    throw new MountError('E_LETTER_IN_USE', `Drive ${letter} is already in use`);
  }
  const rclone = resolveRclonePath({ rclonePath: options.rclonePath });
  const args = buildMountArgs({ ...options, letter });
  if (options.extraArgs && options.extraArgs.length > 0) args.push(...options.extraArgs);

  const logger = options.logger ?? { debug: () => undefined };
  fs.mkdirSync(path.dirname(options.logFile), { recursive: true });
  fs.mkdirSync(options.vfsCacheDir, { recursive: true });
  logger.debug?.('mount:rclone', `Starting rclone mount for ${letter} (pid pending, log=${options.logFile})`);

  let child: ChildProcess;
  try {
    child = spawn(rclone.path, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    throw new MountError(
      'E_RCLONE_SPAWN',
      'Unable to start rclone',
      error instanceof Error ? error.message : String(error),
    );
  }

  const handle = new RcloneMountHandleImpl(child, letter, options.logFile, logger);
  const timeoutMs = options.readinessTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const pollMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const deadline = Date.now() + Math.max(0, timeoutMs);

  for (;;) {
    if (handle.running) {
      try {
        if (fs.existsSync(`${letter}\\`)) {
          logger.info?.('mount:rclone', `Drive ${letter} mounted (pid=${String(handle.pid)})`);
          return handle;
        }
      } catch {
        /* keep polling */
      }
    } else {
      const logText = `${handle.tailLog()}\n${readLogTail(options.logFile)}`;
      await handle.stop();
      throw classifyMountFailure(logText, handle.exitCode);
    }
    if (Date.now() >= deadline) {
      const logText = `${handle.tailLog()}\n${readLogTail(options.logFile)}`;
      await handle.stop();
      throw new MountError(
        'E_MOUNT_TIMEOUT',
        `Drive ${letter} did not appear within ${Math.round(timeoutMs / 1000)}s`,
        logText.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 500) || null,
      );
    }
    await delay(pollMs);
  }
}
