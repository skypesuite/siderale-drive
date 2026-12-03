// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import type {
  AccountInfo,
  AuthState,
  CredentialsState,
  DeletionState,
  DriveStatus,
  EventMap,
  EventName,
  IndexEntry,
  LogEntry,
  MountSetupResult,
  NodeInfo,
  OnboardingState,
  RemoveResult,
  SecurityState,
  Settings,
  SpaceInfo,
  SyncChannel,
  SyncCheckResult,
  SyncState,
  TransferRecord,
} from '../../shared/types';
import { ChunkCache } from './cache';
import { CredentialsService, type Credentials } from './credentials';
import { IndexStore } from './index-store';
import { IndexSync } from './index-sync';
import { MockRemoteStore } from './mock-remote';
import type { MountController } from './mount-controller';
import { OnboardingService } from './onboarding';
import { LocalDriveProvider } from './provider';
import type { RemoteStore } from './remote';
import { SecurityService } from './security';
import { RemoteProxy, TelegramLink, type TelegramLinkReason } from './telegram-link';
import { ensureDriveChannel, TransferManager } from './transfers';
import type { Backend, Broadcast } from '../services/backend';
import type { Logger } from '../services/logger';
import type { SettingsStore } from '../services/settings';
import type { TelegramService } from '../services/telegram/contract';
import { emptyAuthState } from '../services/telegram/contract';
import { maskChannelId } from '../services/telegram/helpers';
import { isAllowedExternalUrl, projectUrl, redactUrlForLog } from '../security/external-links';
import type { DriveProvider } from '../mount/provider';

const GIB = 1024 ** 3;
const SOFT_LIMIT = 2 * 1024 * GIB;
const LOCAL_ACCOUNT: AccountInfo = {
  id: 'local-test',
  displayName: 'Prova locale',
  firstName: 'Prova',
  lastName: 'locale',
  username: null,
  phoneMasked: '—',
  premium: true,
  avatarColor: '#4AA8FF',
  initials: 'PL',
};

interface TelegramHooks {
  onAuthChange(state: AuthState): void;
  onLog(level: 'debug' | 'info' | 'warn' | 'error', message: string): void;
  onFloodWait(seconds: number, operation: string): void;
}

export interface RealBackendOptions {
  logger: Logger;
  settings: SettingsStore;
  dataDir: string;
  logsDir: string;
  cacheDir: string;
  broadcast: Broadcast;
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  isPortable: boolean;
  testMode: boolean;
  localTest: boolean;
  /**
   * Optional alternate directory for the DPAPI credentials file
   * (`credentials.bin`). Defaults to dataDir. Test harness only: it lets a test
   * data folder reuse the already-encrypted credentials of the installed app
   * without copying or printing them.
   */
  credentialsDir?: string;
  bundledCredentials: Credentials | null;
  createTelegram(hooks: TelegramHooks, resolveCredentials: () => Promise<Credentials | null>): TelegramService;
  createMount(provider: DriveProvider, dataDir: string, logger: Logger): MountController;
}

interface SyncCache {
  lastScanAt: number | null;
  indexedMessages: number;
  byChannel: Record<string, Record<string, number>>;
}

export class RealBackend implements Backend {
  private readonly index: IndexStore;
  private readonly cache: ChunkCache;
  private readonly security: SecurityService;
  private readonly credentials: CredentialsService;
  private readonly onboardingService: OnboardingService;
  private readonly remote = new RemoteProxy();
  private readonly link: TelegramLink;
  private readonly provider: LocalDriveProvider;
  private readonly transferManager: TransferManager;
  private readonly indexSync: IndexSync;
  private readonly mountCtl: MountController;
  private telegram: TelegramService | null = null;
  private auth: AuthState = emptyAuthState('starting');
  private online = false;
  private scanning = false;
  private syncCache: SyncCache = { lastScanAt: null, indexedMessages: 0, byChannel: {} };
  private syncFile: string;
  private telegramRestartChain: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor(private readonly opts: RealBackendOptions) {
    this.syncFile = path.join(opts.dataDir, 'sync-state.json');
    this.index = new IndexStore(opts.dataDir);
    this.cache = new ChunkCache(opts.cacheDir, () => this.opts.settings.get().cacheMaxBytes);
    this.security = new SecurityService(
      opts.dataDir,
      opts.logger,
      () => this.opts.settings.get().encryptionEnabled,
      (enabled) => {
        this.opts.settings.update({ encryptionEnabled: enabled });
      },
    );
    this.credentials = new CredentialsService(opts.credentialsDir ?? opts.dataDir, opts.bundledCredentials, opts.logger);
    this.onboardingService = new OnboardingService(opts.dataDir);
    this.provider = new LocalDriveProvider({
      index: this.index,
      remote: this.remote,
      cache: this.cache,
      dataDir: opts.dataDir,
      logger: opts.logger,
      hooks: {
        onMutation: () => this.onStructureChanged(),
        onUploadNeeded: (nodeId) => this.transferManager.enqueue(nodeId),
        onDeleteNeeded: (channelId, ids) => this.transferManager.enqueueDeletion(channelId, ids),
        onNodesRemoved: (nodeIds) => this.transferManager.purgeNodes(nodeIds),
        encryptionKey: () => this.security.getKey(),
        settings: () => this.opts.settings.get(),
      },
    });
    this.transferManager = new TransferManager({
      index: this.index,
      remote: this.remote,
      dataDir: opts.dataDir,
      cache: this.cache,
      // transfers.delete / provider removal share the exact same deletion
      // pipeline used by the Explorer/WebDAV DELETE.
      deleteNode: (nodeId) => this.provider.removeNodeById(nodeId),
      logger: opts.logger,
      settings: () => this.opts.settings.get(),
      encryptionKey: () => this.security.getKey(),
      onProgress: (records) => this.opts.broadcast('transfers', records),
      onToast: (kind, messageKey) => this.toast(kind, messageKey),
      onStructureChanged: () => this.onStructureChanged(),
    });
    this.indexSync = new IndexSync({
      index: this.index,
      remote: this.remote,
      dataDir: opts.dataDir,
      logger: opts.logger,
      isOnline: () => this.online,
      encryptionKey: () => this.security.getKey(),
      encryptionEnabled: () => this.opts.settings.get().encryptionEnabled,
      onMerged: () => this.onStructureChanged(),
    });
    this.mountCtl = opts.createMount(this.provider, opts.dataDir, opts.logger);
    this.mountCtl.onStatusChange?.((status) => this.opts.broadcast('drive', status));
    // The auth/remote state machine. It attaches the live Telegram store to the
    // proxy before any channel/mount work and detaches it on offline/error/logout.
    this.link = new TelegramLink({
      proxy: this.remote,
      resolveRemote: () => {
        const telegram = this.telegram;
        if (!telegram) throw new Error('E_NOT_AUTHENTICATED');
        return telegram.remote();
      },
      activate: (remote) => this.activateOnline(remote),
      deactivate: (reason) => this.deactivateOnline(reason),
      log: (level, message) => this.opts.logger[level]('drive', message),
    });
    this.loadSyncCache();
    opts.logger.onEntry((entry) => {
      if (entry.level === 'error' || entry.level === 'warn' || entry.level === 'info') {
        this.opts.broadcast('logs', opts.logger.list());
      }
    });
  }

  private loadSyncCache(): void {
    try {
      if (fs.existsSync(this.syncFile)) {
        this.syncCache = JSON.parse(fs.readFileSync(this.syncFile, 'utf8')) as SyncCache;
      }
    } catch {
      /* ignore */
    }
  }

  private saveSyncCache(): void {
    try {
      fs.writeFileSync(this.syncFile, JSON.stringify(this.syncCache, null, 2), 'utf8');
    } catch {
      /* ignore */
    }
  }

  async init(): Promise<void> {
    this.opts.logger.info('app', `Index loaded: ${this.index.allNodes().length} nodes, device ${this.anonRef(this.index.deviceId)}`);
    await this.mountCtl.init();
    if (this.opts.localTest) {
      this.remote.attach(new MockRemoteStore(this.opts.dataDir));
      this.online = true;
      this.auth = { ...emptyAuthState('online'), account: LOCAL_ACCOUNT };
      this.opts.broadcast('auth', this.auth);
      await this.activateOnline(this.remote);
      return;
    }
    this.telegram = this.createTelegramService();
    await this.telegram.init();
    const restored = await this.telegram.restore().catch(() => false);
    // Deterministic startup: if restore emits `online`, the link starts the
    // activation asynchronously; wait for the channel/mount work to finish
    // before init() resolves and the IPC layer can issue mount/list calls.
    await this.link.waitForIdle();
    if (!restored) {
      const telegramState = this.telegram.authState();
      this.auth = emptyAuthState(telegramState.errorCode ? 'error' : 'logged_out');
      this.auth.errorCode = telegramState.errorCode;
      this.auth.errorDetail = telegramState.errorDetail;
      this.opts.broadcast('auth', this.auth);
    }
  }

  private createTelegramService(): TelegramService {
    return this.opts.createTelegram(
      {
        onAuthChange: (state) => this.handleAuth(state),
        onLog: (level, message) => this.opts.logger[level]('telegram', message),
        onFloodWait: (seconds, operation) => {
          this.opts.logger.warn('telegram', `FLOOD_WAIT ${seconds}s during ${operation}`);
          this.toast('warning', 'toast.floodWait');
        },
      },
      async () => this.credentials.resolve(),
    );
  }

  private handleAuth(state: AuthState): void {
    this.auth = state;
    this.opts.broadcast('auth', state);
    if (this.opts.localTest) return;
    // Single in-flight activation/teardown state machine (see telegram-link.ts):
    // repeated `online` notifications are coalesced, offline/error/logged_out
    // detach exactly once.
    void this.link.handleAuthState(state);
  }

  /** Runs after `TelegramLink` attached the live remote store to the proxy. */
  private async activateOnline(remote: RemoteStore): Promise<void> {
    if (this.disposed) return;
    this.online = true;
    if (this.opts.localTest) {
      this.transferManager.start();
      await this.ensureDriveChannelLogged(remote);
      return;
    }
    const settings = this.opts.settings.get();
    // 1) The drive channel must exist before any transfer/index/mount work.
    const channelReady = await this.ensureDriveChannelLogged(remote);
    if (this.disposed || !this.online || !channelReady) return;
    // 2) Now start the engines that depend on the channel.
    this.transferManager.start();
    this.indexSync.start();
    await this.indexSync.pull().catch((error) => this.opts.logger.warn('index-sync', `Initial pull failed: ${String(error)}`));
    if (this.disposed || !this.online) return;
    this.opts.broadcast('drive', this.mountCtl.status());
    this.opts.broadcast('space', await this.space());
    if (settings.autoMount) {
      try {
        await this.mount(settings.driveLetter);
      } catch (error) {
        this.opts.logger.warn('drive', `Auto-mount failed: ${String(error)}`);
      }
    }
  }

  /** Called once per attach when Telegram goes offline/error/logged out/restart. */
  private deactivateOnline(reason: TelegramLinkReason): void {
    this.online = false;
    this.transferManager.stop();
    this.indexSync.stop();
    this.opts.logger.info('drive', `Telegram offline (${reason}): transfers and index sync stopped`);
    if (reason === 'logged_out' || reason === 'restart' || reason === 'dispose') {
      this.opts.broadcast('drive', this.mountCtl.status());
    }
  }

  private async ensureDriveChannelLogged(remote: RemoteStore): Promise<boolean> {
    try {
      const channelId = await ensureDriveChannel(this.index, remote, this.opts.settings.get());
      // Stable marker grepped by the live-test harness; the id is masked.
      this.opts.logger.info('drive', `Drive channel ready: ${maskChannelId(channelId)}`);
      return true;
    } catch (error) {
      this.opts.logger.warn('drive', `Drive channel not ready: ${String(error)}`);
      return false;
    }
  }

  private assertOnline(): void {
    if (!this.online) throw new Error('E_NOT_AUTHENTICATED');
  }

  /** Stable salted anonymous reference for logs (never a name/path/raw id). */
  private anonRef(token: string): string {
    const logger = this.opts.logger as unknown as { anonId?(value: string): string };
    if (typeof logger.anonId === 'function') return `anon-${logger.anonId(token)}`;
    return `anon-${crypto.createHash('sha256').update(token).digest('hex').slice(0, 8)}`;
  }

  private toast(kind: 'info' | 'success' | 'warning' | 'error', messageKey: string): void {
    this.opts.broadcast('toast', { id: Date.now() + Math.floor(Math.random() * 1000), kind, messageKey });
  }

  private onStructureChanged(): void {
    this.indexSync.markDirty();
    this.opts.broadcast('drive', this.mountCtl.status());
    void this.space().then((space) => this.opts.broadcast('space', space));
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.link.dispose();
    this.transferManager.stop();
    this.indexSync.stop();
    this.index.save();
    try {
      await this.mountCtl.dispose();
    } catch (error) {
      this.opts.logger.warn('drive', `Mount dispose error: ${String(error)}`);
    }
    try {
      await this.telegram?.dispose();
    } catch {
      /* ignore */
    }
  }

  async appInfo(): Promise<NodeInfo> {
    const driver = this.mountCtl.driverInfo();
    return {
      appVersion: this.opts.appVersion,
      electronVersion: this.opts.electronVersion,
      chromeVersion: this.opts.chromeVersion,
      nodeVersion: this.opts.nodeVersion,
      platform: process.platform,
      arch: process.arch,
      isPortable: this.opts.isPortable,
      dataDir: this.opts.dataDir,
      logsDir: this.opts.logsDir,
      cacheDir: this.opts.cacheDir,
      winfspVersion: driver.version,
      rcloneVersion: driver.rcloneVersion,
      testMode: this.opts.testMode,
      systemLanguage: app.getSystemLocale().toLowerCase().startsWith('it') ? 'it' : 'en',
    };
  }

  async openExternal(kind: 'manual' | 'license' | 'telegramApi' | 'projectPage' | 'thirdParty'): Promise<void> {
    if (kind === 'telegramApi') {
      await this.openExternalUrl('https://my.telegram.org/apps');
      return;
    }
    if (kind === 'projectPage') {
      const url = projectUrl();
      if (url) {
        await this.openExternalUrl(url);
        return;
      }
    }
    const file =
      kind === 'manual'
        ? 'MANUALE_IT.md'
        : kind === 'license'
          ? 'LICENSE'
          : kind === 'thirdParty'
            ? 'THIRD-PARTY-NOTICES.md'
            : 'README.md';
    await this.openLocalDoc(file);
  }

  /** Allowlisted external link opener (never trusts the renderer blindly). */
  private async openExternalUrl(url: string): Promise<void> {
    if (!isAllowedExternalUrl(url)) {
      this.opts.logger.warn('security', `Blocked external URL: ${redactUrlForLog(url)}`);
      return;
    }
    try {
      await shell.openExternal(url);
    } catch (error) {
      this.opts.logger.warn('security', `Unable to open external URL: ${redactUrlForLog(url)} (${String(error)})`);
    }
  }

  private async openLocalDoc(name: string): Promise<void> {
    const candidates = [
      path.join(process.resourcesPath ?? '', 'docs', name),
      path.join(app.getAppPath(), '..', 'docs', name),
      path.join(app.getAppPath(), 'docs', name),
      path.join(process.cwd(), 'docs', name),
      path.join(process.cwd(), name),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        await shell.openPath(candidate);
        return;
      }
    }
    this.opts.logger.warn('app', `Document not found: ${name}`);
    await shell.openPath(this.opts.dataDir);
  }

  async openDocs(kind: 'manual' | 'install' | 'security'): Promise<void> {
    const map = {
      manual: 'MANUALE_IT.md',
      install: 'INSTALL_GUIDE.md',
      security: 'SECURITY.md',
    } as const;
    await this.openLocalDoc(map[kind]);
  }

  async openDataDir(): Promise<void> {
    await shell.openPath(this.opts.dataDir);
  }

  async openLogDir(): Promise<void> {
    await shell.openPath(this.opts.logsDir);
  }

  async quit(): Promise<void> {
    await this.dispose();
    app.quit();
  }

  authState(): AuthState {
    return this.auth;
  }

  async startQr(): Promise<void> {
    this.requireTelegram().startQrLogin();
  }

  async cancelAuth(): Promise<void> {
    await this.telegram?.cancelLogin();
  }

  async phone(phone: string): Promise<void> {
    this.requireTelegram().submitPhone(phone);
  }

  async code(code: string): Promise<void> {
    this.requireTelegram().submitCode(code);
  }

  async password(password: string): Promise<void> {
    this.requireTelegram().submitPassword(password);
  }

  private requireTelegram(): TelegramService {
    if (!this.telegram) throw new Error('E_NO_TELEGRAM');
    return this.telegram;
  }

  async logout(): Promise<void> {
    try {
      await this.mountCtl.unmount();
    } catch {
      /* ignore */
    }
    // User-initiated logout keeps the existing unmount behaviour; the link
    // detaches the proxy and stops transfers/index-sync exactly once.
    this.link.detach('logged_out');
    if (this.telegram) {
      await this.telegram.logout();
    } else {
      this.online = false;
      this.transferManager.stop();
      this.indexSync.stop();
      this.auth = emptyAuthState('logged_out');
      this.opts.broadcast('auth', this.auth);
    }
    this.opts.broadcast('drive', this.mountCtl.status());
  }

  account(): AccountInfo | null {
    return this.auth.account;
  }

  settings(): Settings {
    return this.opts.settings.get();
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const previous = this.opts.settings.get();
    const next = this.opts.settings.update(patch);
    // Live limits: downloads pick the new semaphore limit, uploads read the
    // setting on every pump/speed reservation.
    this.provider.refreshLimits();
    this.opts.broadcast('settings', next);
    if (patch.driveLetter && this.mountCtl.status().mounted) {
      this.toast('info', 'toast.driveLetterChanged');
    }
    if (patch.deviceName !== undefined && next.deviceName !== previous.deviceName) {
      // The device name is part of the GramJS session fingerprint: restart the
      // client cleanly (session in the DPAPI vault is preserved).
      this.opts.logger.info('telegram', 'Device name changed: restarting Telegram client with the saved session');
      try {
        await this.restartTelegram();
      } catch (error) {
        this.opts.logger.warn('telegram', `Telegram restart after device-name change failed: ${String(error)}`);
      }
    }
    return next;
  }

  async resetSettings(): Promise<Settings> {
    const next = this.opts.settings.reset();
    this.opts.broadcast('settings', next);
    return next;
  }

  driveStatus(): DriveStatus {
    const status = this.mountCtl.status();
    return { ...status, stagingPath: path.join(this.opts.dataDir, 'staging') };
  }

  async mount(letter?: string): Promise<DriveStatus> {
    this.assertOnline();
    const settings = this.opts.settings.get();
    const vault = this.security.state();
    if (vault.locked) throw new Error('E_VAULT_LOCKED');
    await ensureDriveChannel(this.index, this.remote, settings);
    const status = await this.mountCtl.mount(letter ?? settings.driveLetter);
    this.opts.broadcast('drive', status);
    this.toast('success', 'toast.driveMounted');
    return status;
  }

  async unmount(): Promise<DriveStatus> {
    const status = await this.mountCtl.unmount();
    this.opts.broadcast('drive', status);
    this.toast('info', 'toast.driveUnmounted');
    return status;
  }

  async installDriver(): Promise<MountSetupResult> {
    const result = await this.mountCtl.installDriver();
    this.opts.broadcast('drive', this.mountCtl.status());
    return result;
  }

  async openExplorer(): Promise<void> {
    const status = this.mountCtl.status();
    if (status.mounted && status.letter) {
      await shell.openPath(`${status.letter}:\\`);
    } else {
      await shell.openPath(this.opts.dataDir);
    }
  }

  async space(): Promise<SpaceInfo> {
    const stats = this.provider.statistics();
    return {
      usedBytes: stats.usedBytes,
      limitBytes: null,
      warnBytes: this.opts.settings.get().spaceWarnBytes,
      fileCount: stats.fileCount,
      folderCount: stats.folderCount,
      premium: this.auth.account?.premium ?? false,
    };
  }

  async list(p?: string): Promise<IndexEntry[]> {
    return this.provider.listEntries(p ?? '/');
  }

  async reveal(p: string): Promise<void> {
    const status = this.mountCtl.status();
    if (status.mounted && status.letter) {
      const normalized = p.replace(/^\/+/, '').split('/').join('\\');
      shell.showItemInFolder(`${status.letter}:\\${normalized}`);
    }
  }

  /**
   * Permanent deletion of files/folders (recursive) by virtual path. Works
   * offline too: the index tombstone and local cleanup happen immediately, the
   * Telegram messages go into the persistent retry queue.
   */
  async remove(paths: string[]): Promise<RemoveResult> {
    const removed = this.provider.removePaths(paths);
    return { removed, pending: this.transferManager.deletionState().pending };
  }

  async deletionState(): Promise<DeletionState> {
    return this.transferManager.deletionState();
  }

  transfersList(): TransferRecord[] {
    return this.transferManager.records();
  }

  transfers(): TransferRecord[] {
    return this.transfersList();
  }

  async pauseTransfer(id: string): Promise<void> {
    this.transferManager.pause(id);
  }

  async resumeTransfer(id: string): Promise<void> {
    this.transferManager.resume(id);
  }

  async cancelTransfer(id: string): Promise<void> {
    this.transferManager.cancel(id);
  }

  async clearTransfers(): Promise<void> {
    this.transferManager.clearCompleted();
  }

  async deleteTransfer(id: string): Promise<void> {
    await this.transferManager.deleteTransfer(id);
  }

  syncState(): SyncState {
    return {
      enabled: this.opts.settings.get().syncEnabled,
      scanning: this.scanning,
      indexedMessages: this.syncCache.indexedMessages,
      selectedCount: this.opts.settings.get().syncChannelIds.length,
      lastScanAt: this.syncCache.lastScanAt,
      errorCode: null,
    };
  }

  async syncChannels(): Promise<SyncChannel[]> {
    this.assertOnline();
    const selected = new Set(this.opts.settings.get().syncChannelIds);
    const channels = await this.remote.listChannels();
    const result: SyncChannel[] = [
      {
        id: 'saved',
        title: 'Saved Messages',
        kind: 'saved',
        selected: selected.has('saved'),
        mediaCount: this.countMedia('saved'),
        lastMessageAt: null,
      },
      ...channels.map((channel) => ({
        id: channel.id,
        title: channel.title,
        kind: 'channel' as const,
        selected: selected.has(channel.id),
        mediaCount: this.countMedia(channel.id),
        lastMessageAt: null,
      })),
    ];
    return result;
  }

  private countMedia(channelId: string): number {
    const bucket = this.syncCache.byChannel[channelId];
    if (!bucket) return 0;
    return Object.values(bucket).reduce((a, b) => a + b, 0);
  }

  async selectSyncChannels(ids: string[]): Promise<SyncChannel[]> {
    await this.updateSettings({ syncChannelIds: ids, syncEnabled: ids.length > 0 });
    this.opts.broadcast('sync', this.syncState());
    return this.syncChannels();
  }

  async rescanSync(): Promise<void> {
    this.assertOnline();
    this.scanning = true;
    this.opts.broadcast('sync', this.syncState());
    try {
      const ids = this.opts.settings.get().syncChannelIds;
      const media = await this.remote.listSyncMedia(ids);
      const byChannel: Record<string, Record<string, number>> = {};
      for (const item of media) {
        byChannel[item.channelId] = byChannel[item.channelId] ?? {};
        byChannel[item.channelId]![item.kind] = (byChannel[item.channelId]![item.kind] ?? 0) + 1;
      }
      this.syncCache = { lastScanAt: Date.now(), indexedMessages: media.length, byChannel };
      this.saveSyncCache();
      this.toast('success', 'toast.syncDone');
    } finally {
      this.scanning = false;
      this.opts.broadcast('sync', this.syncState());
    }
  }

  /**
   * On-demand "Cerca modifiche ora" (Sync page button): pull the newest remote
   * index generation, merge it, push pending local changes (forced, bypassing
   * the 8 s debounce) and refresh the UI. Never throws when Telegram is offline.
   */
  async checkForChanges(): Promise<SyncCheckResult> {
    const generationBefore = this.index.generation;
    if (!this.online) {
      this.opts.logger.info('index-sync', `On-demand index check skipped: Telegram offline (generation ${generationBefore})`);
      return { merged: false, generation: generationBefore, online: false };
    }
    let merged = false;
    let pushed = false;
    try {
      merged = await this.indexSync.pull();
    } catch (error) {
      this.opts.logger.warn('index-sync', `On-demand pull failed: ${String(error)}`);
    }
    try {
      if (this.indexSync.hasPendingChanges()) {
        await this.indexSync.push(true);
        pushed = true;
      }
    } catch (error) {
      this.opts.logger.warn('index-sync', `On-demand push failed: ${String(error)}`);
    }
    this.index.saveIfDirty();
    this.opts.broadcast('drive', this.mountCtl.status());
    this.opts.broadcast('space', await this.space());
    const generation = this.index.generation;
    this.opts.logger.info(
      'index-sync',
      `On-demand index check: merged=${merged} pushed=${pushed} generation=${generationBefore}->${generation} online=${this.online}`,
    );
    return { merged, generation, online: this.online };
  }

  async logs(filter?: { level?: string; search?: string }): Promise<LogEntry[]> {
    return this.opts.logger.list(filter);
  }

  async clearLogs(): Promise<void> {
    this.opts.logger.clear();
    this.opts.broadcast('logs', []);
  }

  /**
   * "Cancella registro e cronologia" (Settings → Sicurezza): wipes the in-memory
   * log, deletes the log files on disk and drops completed/canceled/failed
   * transfer history. Pending Telegram deletions and the index are preserved.
   */
  async clearLogsAndHistory(): Promise<void> {
    this.transferManager.clearHistory();
    await this.opts.logger.clearAll();
    this.opts.broadcast('logs', []);
    this.opts.broadcast('transfers', this.transferManager.records());
  }

  async exportLogs(): Promise<string> {
    return this.opts.logger.exportTo(path.join(this.opts.logsDir, `siderale-logs-${Date.now()}.txt`));
  }

  securityState(): SecurityState {
    return this.security.state();
  }

  async unlockVault(passphrase: string): Promise<SecurityState> {
    if (!this.security.unlock(passphrase)) throw new Error('E_PASSPHRASE_WRONG');
    this.toast('success', 'toast.vaultUnlocked');
    return this.security.state();
  }

  async enableEncryption(passphrase: string): Promise<SecurityState> {
    this.security.create(passphrase);
    this.opts.broadcast('settings', this.opts.settings.get());
    this.toast('success', 'toast.encryptionEnabled');
    return this.security.state();
  }

  async disableEncryption(passphrase: string): Promise<SecurityState> {
    const encrypted = this.index.allNodes().filter((n) => n.encrypted && !n.deleted).length;
    this.security.disable(passphrase, encrypted);
    this.opts.broadcast('settings', this.opts.settings.get());
    this.toast('info', 'toast.encryptionDisabled');
    return this.security.state();
  }

  async exportRecovery(passphrase?: string): Promise<string> {
    const file = this.security.exportRecovery(passphrase);
    this.toast('success', 'toast.recoveryExported');
    return file;
  }

  async exportRecoveryTo(targetPath: string, passphrase?: string): Promise<import('../../shared/types').RecoveryExportInfo> {
    const result = this.security.exportRecoveryTo(targetPath, passphrase);
    this.toast('success', 'toast.recoveryExported');
    return result;
  }

  async hasLegacyRecovery(): Promise<boolean> {
    return this.security.hasLegacyRecovery();
  }

  async moveLegacyRecoveryTo(targetPath: string): Promise<boolean> {
    return this.security.moveLegacyRecoveryTo(targetPath);
  }

  async deleteLegacyRecovery(): Promise<boolean> {
    return this.security.deleteLegacyRecovery();
  }

  async verifyPassphrase(passphrase: string): Promise<boolean> {
    return this.security.verify(passphrase);
  }

  async keyFingerprint(): Promise<string | null> {
    return this.security.fingerprint();
  }

  async credentialsState(): Promise<CredentialsState> {
    return this.credentials.state();
  }

  async setCredentials(apiId: number, apiHash: string): Promise<CredentialsState> {
    const state = await this.credentials.set(apiId, apiHash);
    await this.restartTelegram();
    return state;
  }

  async clearCredentials(): Promise<CredentialsState> {
    const state = await this.credentials.clear();
    await this.restartTelegram();
    return state;
  }

  /**
   * Re-creates the Telegram client (credentials or device-name change). The
   * StringSession stays in the DPAPI vault, so the account stays logged in.
   * Serialised through a promise chain so rapid settings changes cannot start
   * two overlapping initialisations.
   */
  private restartTelegram(): Promise<void> {
    if (this.opts.localTest) return Promise.resolve();
    const run = async (): Promise<void> => {
      if (this.disposed) return;
      this.link.detach('restart');
      try {
        await this.telegram?.dispose();
      } catch {
        /* ignore */
      }
      this.telegram = null;
      this.telegram = this.createTelegramService();
      await this.telegram.init();
      const restored = await this.telegram.restore().catch(() => false);
      await this.link.waitForIdle();
      if (!restored) {
        const telegramState = this.telegram.authState();
        this.auth = emptyAuthState(telegramState.errorCode ? 'error' : 'logged_out');
        this.auth.errorCode = telegramState.errorCode;
        this.auth.errorDetail = telegramState.errorDetail;
        this.opts.broadcast('auth', this.auth);
      }
    };
    const next = this.telegramRestartChain.then(run, run);
    this.telegramRestartChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async onboarding(): Promise<OnboardingState> {
    return this.onboardingService.get();
  }

  async completeOnboarding(encryptionEnabled: boolean): Promise<void> {
    this.onboardingService.complete(encryptionEnabled);
  }

  broadcastLogEntry(entry: LogEntry): void {
    this.opts.broadcast('logs', [entry] as unknown as EventMap['logs']);
  }

  /**
   * Test harness only (never exposed through IPC): drops the Telegram
   * connection so the monitor/backoff/reconnect path runs. No-op unless the
   * backend was started in test mode.
   */
  async debugSimulateNetworkDrop(): Promise<void> {
    if (!this.opts.testMode) return;
    try {
      await this.telegram?.simulateConnectionDrop?.();
    } catch (error) {
      this.opts.logger.warn('test', `simulateConnectionDrop failed: ${String(error)}`);
    }
  }

  /** Used by the drive self-test. */
  diagnostics(): { online: boolean; indexNodes: number; deviceId: string; staging: string } {
    return {
      online: this.online,
      indexNodes: this.index.allNodes().length,
      deviceId: this.index.deviceId,
      staging: path.join(this.opts.dataDir, 'staging'),
    };
  }
}

export { emptyAuthState };
