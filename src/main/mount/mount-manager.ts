// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * MountManager: the single entry point the Electron main process uses to turn
 * the Siderale storage engine into a Windows drive letter.
 *
 * Pipeline (see docs/mount-architecture.md):
 *
 *   DriveProvider  ->  WebDavServer (loopback + capability token)
 *                  ->  rclone.exe mount  ->  WinFsp  ->  S:\
 *
 * The manager owns lifecycle, configuration, token rotation, status reporting
 * and error translation. It never logs the capability token and it never
 * installs drivers on its own: `installDriver()` is only called by the app
 * after the user consented to the UAC prompt.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { DriveStatus, MountSetupResult } from '../../shared/types';
import type { DriveProvider } from './provider';
import {
  MountError,
  formatRcloneSize,
  isDriveLetterFree,
  isMountError,
  normalizeDriveLetter,
  noopLogger,
} from './common';
import type { MountLogger } from './common';
import {
  RCLONE_VOLUME_NAME,
  buildRcloneConfig,
  obscureToken,
  prepareMountDirectories,
  readRcloneVersion,
  resolveRclonePath,
  startMount,
  waitForDriveGone,
  writeRcloneConfig,
} from './rclone';
import type { RcloneMountHandle, RcloneMountPaths } from './rclone';
import { WebDavServer } from './webdav-server';
import { detectWinFsp, installDriver as installWinFspDriver } from './winfsp';
import type { WinFspInfo, WinFspInstallResult } from './winfsp';

const DEFAULT_CACHE_BYTES = 10 * 1024 ** 3; // 10 GiB
const DEFAULT_UNMOUNT_TIMEOUT_MS = 10_000;

export interface MountCacheSettings {
  /** Disk budget for rclone's VFS cache (bytes). Falls back to cacheMaxBytes. */
  stagingMaxBytes?: number;
  /** Read cache budget from settings, used when stagingMaxBytes is absent. */
  cacheMaxBytes?: number;
}

export interface MountManagerOptions {
  /** WebDAV port; 0 (default) selects a free port. */
  port?: number;
  /** Explicit rclone.exe path (otherwise resolved from resources/vendor). */
  rclonePath?: string;
  /** Electron `process.resourcesPath` equivalent (packaged app). */
  resourcesPath?: string;
  /** Development checkout root. */
  appRoot?: string;
  /** Override WinFsp detection (tests / diagnostics). */
  driverInfo?: WinFspInfo;
  /** Skip the "driver installed" gate. Tests only: a mount will still fail without WinFsp. */
  skipDriverCheck?: boolean;
  /** How long to wait for the drive letter after spawning rclone. */
  readinessTimeoutMs?: number;
  pollIntervalMs?: number;
  unmountTimeoutMs?: number;
  /** Explicit WinFsp MSI path for installDriver(). */
  winfspMsiPath?: string;
  /** Default volume label. */
  volumeName?: string;
}

export interface MountManagerDeps {
  dataDir: string;
  logger: MountLogger;
  provider: DriveProvider;
  options?: MountManagerOptions;
}

export interface MountInitInfo {
  port: number | null;
  /** Mount URL including the capability token. Diagnostics only: never log. */
  url: string | null;
  driverInstalled: boolean;
  driverVersion: string | null;
  stagingPath: string;
  configPath: string;
  logFile: string;
  rcloneVersion: string | null;
}

export type MountStatusEvent =
  | { type: 'status'; status: DriveStatus }
  | { type: 'log'; level: 'debug' | 'info' | 'warn' | 'error'; message: string };

type StatusListener = (status: DriveStatus) => void;
type LogListener = (event: { level: 'info' | 'warn' | 'error'; message: string }) => void;

export class MountManager {
  private readonly dataDir: string;
  private readonly logger: MountLogger;
  private readonly provider: DriveProvider;
  private readonly options: MountManagerOptions;

  private readonly paths: RcloneMountPaths;
  private readonly statusListeners = new Set<StatusListener>();
  private readonly logListeners = new Set<LogListener>();

  private server: WebDavServer | null = null;
  private mountHandle: RcloneMountHandle | null = null;
  private driver: WinFspInfo = { installed: false, version: null, installDir: null, dllPath: null, source: null };
  private rcloneVersion: string | null = null;
  private stagingPath: string;
  private currentStatus: DriveStatus;
  private initialized = false;

  constructor(deps: MountManagerDeps) {
    if (!deps || typeof deps.dataDir !== 'string' || deps.dataDir.length === 0) {
      throw new Error('MountManager requires a dataDir');
    }
    if (!deps.provider) throw new Error('MountManager requires a provider');
    this.dataDir = deps.dataDir;
    this.logger = deps.logger ?? noopLogger;
    this.provider = deps.provider;
    this.options = deps.options ?? {};
    this.paths = prepareMountDirectories(this.dataDir);
    this.stagingPath = this.paths.vfsCacheDir;
    this.currentStatus = {
      mounted: false,
      letter: null,
      mode: 'unmounted',
      driverInstalled: false,
      driverVersion: null,
      ready: false,
      busy: false,
      errorCode: null,
      stagingPath: this.paths.vfsCacheDir,
    };
  }

  get dataDirectory(): string {
    return this.dataDir;
  }

  get mountDirectory(): string {
    return this.paths.mountDir;
  }

  get configPath(): string {
    return this.paths.configPath;
  }

  get logFile(): string {
    return this.paths.logFile;
  }

  get stagingDirectory(): string {
    return this.stagingPath;
  }

  /**
   * Prepares directories, detects WinFsp and starts the local WebDAV server.
   * Safe to call once; the app should call it during bootstrap.
   */
  async init(): Promise<MountInitInfo> {
    if (this.initialized && this.server?.running) {
      return this.buildInitInfo();
    }
    fs.mkdirSync(this.paths.mountDir, { recursive: true });
    fs.mkdirSync(this.paths.vfsCacheDir, { recursive: true });

    this.driver = this.options.driverInfo ?? (await this.safeDetectDriver());
    this.updateStatus({ driverInstalled: this.driver.installed, driverVersion: this.driver.version });

    this.server = new WebDavServer({
      provider: this.provider,
      logger: this.logger,
      port: this.options.port ?? 0,
    });
    try {
      const info = await this.server.start();
      this.logger.debug('mount:server', `WebDAV server ready on loopback port ${info.port}`);
    } catch (error) {
      this.server = null;
      this.logger.error?.('mount:server', 'Failed to start the local WebDAV server', error);
      this.updateStatus({ ready: false, errorCode: 'E_SERVER_START' });
      throw new MountError('E_SERVER_START', 'Unable to start the local WebDAV server', errorMessage(error));
    }

    this.rcloneVersion = await this.safeRcloneVersion();
    this.initialized = true;
    this.updateStatus({ ready: true, errorCode: null });
    this.logger.info?.(
      'mount',
      `Mount pipeline ready (WinFsp ${this.driver.installed ? this.driver.version ?? 'detected' : 'not installed'}, rclone ${this.rcloneVersion ?? 'unknown'})`,
    );
    return this.buildInitInfo();
  }

  statusSnapshot(): DriveStatus {
    return { ...this.currentStatus };
  }

  /** Alias matching the Backend interface naming. */
  status(): DriveStatus {
    return this.statusSnapshot();
  }

  getMountUrl(): string | null {
    if (!this.server?.running) return null;
    try {
      return this.server.urlFor('/');
    } catch {
      return null;
    }
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onLog(listener: LogListener): () => void {
    this.logListeners.add(listener);
    return () => {
      this.logListeners.delete(listener);
    };
  }

  async refreshDriver(): Promise<WinFspInfo> {
    this.driver = await this.safeDetectDriver();
    this.updateStatus({ driverInstalled: this.driver.installed, driverVersion: this.driver.version });
    return this.driver;
  }

  /** Thin wrapper around winfsp.installDriver(); call only after user consent. */
  async installDriver(): Promise<WinFspInstallResult> {
    if (this.driver.installed) {
      return { result: 'already_installed', errorCode: null, driverVersion: this.driver.version };
    }
    const result = await installWinFspDriver({
      msiPath: this.options.winfspMsiPath,
      resourcesPath: this.options.resourcesPath,
      rootDir: this.options.appRoot,
    });
    await this.refreshDriver();
    return result;
  }

  /**
   * Mounts the drive on `letter`. Never throws for expected failures: the
   * returned status carries the stable `errorCode`.
   */
  async mount(letter: string, cacheSettings?: MountCacheSettings): Promise<DriveStatus> {
    if (this.currentStatus.busy) {
      return this.rejectMount('E_BUSY', 'Another mount operation is already running');
    }
    this.setBusy(true);
    try {
      return await this.mountInternal(letter, cacheSettings);
    } catch (error) {
      const mountError = toMountError(error);
      this.logger.error?.(
        'mount',
        this.redactSecrets(mountError.message) ?? mountError.message,
        this.redactSecrets(mountError.detail),
      );
      this.emitLog('error', this.redactSecrets(mountError.message) ?? mountError.message);
      this.updateStatus({ mounted: false, mode: 'unmounted', errorCode: mountError.code, busy: false });
      return this.statusSnapshot();
    } finally {
      this.setBusy(false);
    }
  }

  private async mountInternal(letter: string, cacheSettings?: MountCacheSettings): Promise<DriveStatus> {
    if (!this.initialized || !this.server?.running) {
      await this.init();
    }
    if (this.currentStatus.mounted) {
      await this.unmountSilently();
    }

    const normalized = normalizeDriveLetter(letter);
    if (!normalized) return this.rejectMount('E_INVALID_LETTER', `Invalid drive letter: ${String(letter)}`);
    if (!isDriveLetterFree(normalized)) {
      return this.rejectMount('E_LETTER_IN_USE', `Drive ${normalized} is already in use`);
    }
    if (!this.options.skipDriverCheck && !this.driver.installed) {
      return this.rejectMount('E_DRIVER_MISSING', 'WinFsp is not installed');
    }

    let rclonePath: string;
    try {
      rclonePath = resolveRclonePath({
        rclonePath: this.options.rclonePath,
        resourcesPath: this.options.resourcesPath,
        rootDir: this.options.appRoot,
      }).path;
    } catch (error) {
      const mountError = toMountError(error);
      return this.rejectMount(mountError.code, mountError.message);
    }
    if (!this.rcloneVersion) this.rcloneVersion = await this.safeRcloneVersion(rclonePath);
    if (!this.rcloneVersion) {
      return this.rejectMount('E_RCLONE_MISSING', 'The bundled rclone.exe is not usable');
    }

    // Fresh capability token for every mount; the old URL dies immediately.
    const server = this.server;
    if (!server) return this.rejectMount('E_SERVER_START', 'WebDAV server is not running');
    const token = server.rotateToken();
    const mountUrl = server.urlFor('/');

    let obscured: string;
    try {
      obscured = await obscureToken(rclonePath, token);
    } catch (error) {
      const mountError = toMountError(error);
      return this.rejectMount(mountError.code, mountError.message);
    }
    await writeRcloneConfig(
      this.paths.configPath,
      buildRcloneConfig({ url: mountUrl, obscuredPass: obscured }),
    );

    const cacheBytes = this.pickCacheBytes(cacheSettings);
    const vfsCacheMaxSize = formatRcloneSize(cacheBytes);
    this.logger.info?.('mount', `Mounting ${normalized} (rclone ${this.rcloneVersion ?? '?'}, VFS cache limit ${vfsCacheMaxSize})`);

    let handle: RcloneMountHandle;
    try {
      handle = await startMount({
        letter: normalized,
        configPath: this.paths.configPath,
        vfsCacheDir: this.paths.vfsCacheDir,
        vfsCacheMaxSize,
        logFile: this.paths.logFile,
        volName: this.options.volumeName ?? RCLONE_VOLUME_NAME,
        rclonePath,
        logger: this.logger,
        readinessTimeoutMs: this.options.readinessTimeoutMs,
        pollIntervalMs: this.options.pollIntervalMs,
      });
    } catch (error) {
      const mountError = toMountError(error);
      await fs.promises.rm(this.paths.configPath, { force: true }).catch(() => undefined);
      this.emitLog('error', this.redactSecrets(mountError.message) ?? mountError.message);
      this.updateStatus({ mounted: false, letter: null, mode: 'unmounted', errorCode: mountError.code });
      return this.statusSnapshot();
    }

    this.mountHandle = handle;
    this.attachMountLogging(handle);
    this.updateStatus({
      mounted: true,
      letter: normalized,
      mode: 'winfsp',
      ready: true,
      busy: false,
      errorCode: null,
      stagingPath: this.paths.vfsCacheDir,
    });
    this.emitLog('info', `Drive ${normalized} mounted`);
    return this.statusSnapshot();
  }

  /** Unmounts the drive. Returns a status whose errorCode reports failures. */
  async unmount(): Promise<DriveStatus> {
    if (this.currentStatus.busy) return this.rejectMount('E_BUSY', 'Another mount operation is already running');
    if (!this.currentStatus.mounted && !this.mountHandle) {
      this.updateStatus({ mounted: false, letter: null, mode: 'unmounted', busy: false, stagingPath: this.paths.vfsCacheDir, errorCode: null });
      return this.statusSnapshot();
    }
    this.setBusy(true);
    try {
      return await this.unmountInternal();
    } finally {
      this.setBusy(false);
    }
  }

  private async unmountInternal(): Promise<DriveStatus> {
    const handle = this.mountHandle;
    const letter = this.currentStatus.letter;
    this.mountHandle = null;
    this.updateStatus({ busy: true });
    let stopFailed = false;
    if (handle) {
      this.logger.info?.('mount', `Unmounting ${letter ?? 'drive'}`);
      const stopped = await handle.stop();
      if (!stopped.stopped) {
        stopFailed = true;
        this.logger.warn?.('mount', 'rclone process did not confirm termination');
      }
    }
    let gone = true;
    if (letter) {
      gone = await waitForDriveGone(letter, this.options.unmountTimeoutMs ?? DEFAULT_UNMOUNT_TIMEOUT_MS);
    }
    // The token is rotated on unmount too: any stale URL stops working.
    if (this.server?.running) {
      this.server.rotateToken();
    }
    await fs.promises.rm(this.paths.configPath, { force: true }).catch(() => undefined);

    const errorCode = stopFailed ? 'E_UNMOUNT_STOP_FAILED' : gone ? null : 'E_UNMOUNT_PENDING';
    this.updateStatus({
      mounted: false,
      letter: null,
      mode: 'unmounted',
      busy: false,
      errorCode,
      stagingPath: this.paths.vfsCacheDir,
    });
    this.emitLog(gone ? 'info' : 'warn', gone ? 'Drive unmounted' : 'Drive letter is still present after unmount');
    return this.statusSnapshot();
  }

  /** Best effort unmount used when replacing an existing mount. */
  private async unmountSilently(): Promise<void> {
    try {
      await this.unmountInternal();
    } catch (error) {
      this.logger.warn?.('mount', `Unmount before remount failed: ${errorMessage(error)}`);
    }
  }

  /** Stops rclone and the WebDAV server; call from app quit / dispose(). */
  async dispose(): Promise<void> {
    try {
      if (this.mountHandle) {
        const handle = this.mountHandle;
        this.mountHandle = null;
        await handle.stop();
      }
      if (this.currentStatus.letter) {
        await waitForDriveGone(this.currentStatus.letter, 3000);
      }
    } catch (error) {
      this.logger.warn?.('mount', `Shutdown unmount failed: ${errorMessage(error)}`);
    }
    try {
      if (this.server) {
        const server = this.server;
        this.server = null;
        await server.stop();
      }
    } catch (error) {
      this.logger.warn?.('mount', `Shutdown WebDAV stop failed: ${errorMessage(error)}`);
    }
    await fs.promises.rm(this.paths.configPath, { force: true }).catch(() => undefined);
    this.updateStatus({ mounted: false, letter: null, mode: 'unmounted', busy: false, ready: false, stagingPath: this.paths.vfsCacheDir });
    this.statusListeners.clear();
    this.logListeners.clear();
    this.initialized = false;
  }

  private attachMountLogging(handle: RcloneMountHandle): void {
    handle.onLog((event) => {
      this.emitLog(event.level, event.message);
      if (event.level === 'error' && this.currentStatus.mounted) {
        // rclone died while the drive was supposed to be mounted.
        this.mountHandle = null;
        this.updateStatus({ mounted: false, letter: null, mode: 'unmounted', errorCode: 'E_MOUNT_LOST' });
        this.emitLog('error', 'The drive disappeared because rclone exited unexpectedly');
      }
    });
  }

  private async safeDetectDriver(): Promise<WinFspInfo> {
    try {
      return await detectWinFsp();
    } catch (error) {
      this.logger.warn?.('mount', `WinFsp detection failed: ${errorMessage(error)}`);
      return { installed: false, version: null, installDir: null, dllPath: null, source: null };
    }
  }

  private async safeRcloneVersion(rclonePath?: string): Promise<string | null> {
    try {
      const resolved = rclonePath ?? resolveRclonePath({
        rclonePath: this.options.rclonePath,
        resourcesPath: this.options.resourcesPath,
        rootDir: this.options.appRoot,
      }).path;
      return await readRcloneVersion(resolved);
    } catch {
      return null;
    }
  }

  private pickCacheBytes(cacheSettings?: MountCacheSettings): number {
    const candidates = [cacheSettings?.stagingMaxBytes, cacheSettings?.cacheMaxBytes, DEFAULT_CACHE_BYTES];
    for (const candidate of candidates) {
      if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) return candidate;
    }
    return DEFAULT_CACHE_BYTES;
  }

  private buildInitInfo(): MountInitInfo {
    return {
      port: this.server ? this.server.portNumber : null,
      url: this.getMountUrl(),
      driverInstalled: this.driver.installed,
      driverVersion: this.driver.version,
      stagingPath: this.stagingPath,
      configPath: this.paths.configPath,
      logFile: this.paths.logFile,
      rcloneVersion: this.rcloneVersion,
    };
  }

  private rejectMount(errorCode: string, message: string): DriveStatus {
    this.logger.warn?.('mount', message);
    this.emitLog('warn', message);
    this.updateStatus({ mounted: false, mode: 'unmounted', errorCode, busy: false });
    return this.statusSnapshot();
  }

  private setBusy(busy: boolean): void {
    this.updateStatus({ busy });
  }

  private updateStatus(patch: Partial<DriveStatus>): void {
    this.currentStatus = { ...this.currentStatus, ...patch };
    const snapshot = this.statusSnapshot();
    for (const listener of this.statusListeners) {
      try {
        listener(snapshot);
      } catch {
        /* listener errors must never break the manager */
      }
    }
  }

  private emitLog(level: 'info' | 'warn' | 'error', message: string): void {
    for (const listener of this.logListeners) {
      try {
        listener({ level, message });
      } catch {
        /* ignore listener failures */
      }
    }
  }

  /** Replaces the current capability token in free-form text before logging. */
  private redactSecrets(text?: string | null): string | undefined {
    if (!text) return undefined;
    const token = this.server?.currentToken;
    return token ? text.split(token).join('<redacted-token>') : text;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function toMountError(error: unknown): MountError {
  if (isMountError(error)) return error;
  const record = error as { code?: unknown; message?: unknown } | null;
  const code = typeof record?.code === 'string' && record.code.length > 0 ? record.code : 'E_MOUNT_FAILED';
  return new MountError(code, errorMessage(error), errorMessage(error));
}

export type { DriveStatus, MountSetupResult, RcloneMountPaths, WinFspInfo };
