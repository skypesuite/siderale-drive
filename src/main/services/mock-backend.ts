// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import type {
  AccountInfo,
  AuthState,
  CredentialsState,
  DeletionState,
  DriveStatus,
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
import type { Backend, Broadcast } from './backend';
import { Logger } from './logger';
import { SettingsStore, GIB } from './settings';

const DEMO_ACCOUNT: AccountInfo = {
  id: '100200300',
  displayName: 'Ismaele Ballarin',
  firstName: 'Ismaele',
  lastName: 'Ballarin',
  username: 'ismaele',
  phoneMasked: '+39 3•• ••• 4712',
  premium: true,
  avatarColor: '#2F6FED',
  initials: 'IB',
};

const DEMO_FOLDERS: IndexEntry[] = [
  { id: 'f-photo', parentId: null, name: 'Foto', type: 'folder', size: 0, mtime: Date.now() - 86400000 * 3, sha256: null, encrypted: false, status: 'ready', chunks: 0, kind: 'folder' },
  { id: 'f-video', parentId: null, name: 'Video', type: 'folder', size: 0, mtime: Date.now() - 86400000 * 8, sha256: null, encrypted: false, status: 'ready', chunks: 0, kind: 'folder' },
  { id: 'f-docs', parentId: null, name: 'Documenti', type: 'folder', size: 0, mtime: Date.now() - 86400000 * 12, sha256: null, encrypted: false, status: 'ready', chunks: 0, kind: 'folder' },
  { id: 'f-projects', parentId: null, name: 'Progetti', type: 'folder', size: 0, mtime: Date.now() - 86400000 * 2, sha256: null, encrypted: false, status: 'ready', chunks: 0, kind: 'folder' },
  { id: 'f-archive', parentId: null, name: 'Archivio', type: 'folder', size: 0, mtime: Date.now() - 86400000 * 40, sha256: null, encrypted: false, status: 'ready', chunks: 0, kind: 'folder' },
];

const DEMO_FILES: IndexEntry[] = [
  { id: 'd1', parentId: null, name: 'Siderale - concept.png', type: 'file', size: 2_845_112, mtime: Date.now() - 3600_000, sha256: 'a3f19c'.padEnd(64, '0'), encrypted: false, status: 'ready', chunks: 1, kind: 'image' },
  { id: 'd2', parentId: null, name: 'Presentazione progetto.pdf', type: 'file', size: 8_412_366, mtime: Date.now() - 7200_000, sha256: null, encrypted: false, status: 'ready', chunks: 1, kind: 'document' },
  { id: 'd3', parentId: null, name: 'Estate 2026.mp4', type: 'file', size: 1_284_512_000, mtime: Date.now() - 86400000, sha256: null, encrypted: false, status: 'ready', chunks: 1, kind: 'video' },
  { id: 'd4', parentId: null, name: 'backup-foto.zip', type: 'file', size: 4_294_967_296, mtime: Date.now() - 86400000 * 4, sha256: null, encrypted: false, status: 'uploading', chunks: 3, kind: 'archive' },
  { id: 'd5', parentId: null, name: 'note.txt', type: 'file', size: 1_820, mtime: Date.now() - 600_000, sha256: null, encrypted: false, status: 'ready', chunks: 1, kind: 'document' },
];

const DEMO_SYNC: SyncChannel[] = [
  { id: 'saved', title: 'Messaggi salvati', kind: 'saved', selected: true, mediaCount: 1240, lastMessageAt: Date.now() - 3600_000 },
  { id: 'c1', title: 'Viaggi', kind: 'channel', selected: true, mediaCount: 482, lastMessageAt: Date.now() - 86400000 * 2 },
  { id: 'c2', title: 'Foto famiglia', kind: 'channel', selected: false, mediaCount: 2110, lastMessageAt: Date.now() - 86400000 * 6 },
  { id: 'c3', title: 'Lavoro — referenze', kind: 'channel', selected: false, mediaCount: 96, lastMessageAt: Date.now() - 86400000 * 12 },
  { id: 'c4', title: 'Corsi e dispense', kind: 'channel', selected: false, mediaCount: 310, lastMessageAt: Date.now() - 86400000 * 20 },
];

interface DemoState {
  auth: AuthState;
  transfers: TransferRecord[];
  drive: DriveStatus;
  sync: SyncState;
  security: SecurityState;
}

export interface MockBackendOptions {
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
  demo: 'app' | 'login' | null;
  testMode: boolean;
  systemLanguage: 'it' | 'en';
}

export class MockBackend implements Backend {
  private state: DemoState;
  private tick: NodeJS.Timeout | null = null;
  private qrToken = 0;
  private readonly opts: MockBackendOptions;
  private demoFolders: IndexEntry[];
  private demoFiles: IndexEntry[];

  constructor(opts: MockBackendOptions) {
    this.opts = opts;
    this.demoFolders = DEMO_FOLDERS.map((entry) => ({ ...entry }));
    this.demoFiles = DEMO_FILES.map((entry) => ({ ...entry }));
    const loggedOut: AuthState = {
      phase: opts.demo ? 'qr' : 'logged_out',
      account: null,
      qrDataUrl: null,
      qrExpiresAt: Date.now() + 30_000,
      phoneMasked: null,
      errorCode: null,
      errorDetail: null,
      needsPassword: false,
    };
    this.state = {
      auth: opts.demo === 'app' ? { ...loggedOut, phase: 'online', account: DEMO_ACCOUNT } : loggedOut,
      drive: {
        mounted: opts.demo === 'app',
        letter: opts.demo === 'app' ? opts.settings.get().driveLetter : null,
        mode: opts.demo === 'app' ? 'winfsp' : 'unmounted',
        driverInstalled: true,
        driverVersion: '2.2.26323',
        ready: true,
        busy: false,
        errorCode: null,
        stagingPath: path.join(opts.dataDir, 'staging'),
      },
      transfers: opts.demo === 'app' ? this.seedTransfers() : [],
      sync: {
        enabled: opts.demo === 'app',
        scanning: false,
        indexedMessages: 4998,
        selectedCount: 2,
        lastScanAt: Date.now() - 300_000,
        errorCode: null,
      },
      security: {
        encryptionEnabled: false,
        passphraseSet: false,
        recoveryExported: false,
        keyFingerprint: null,
        locked: false,
      },
    };
  }

  private seedTransfers(): TransferRecord[] {
    const now = Date.now();
    return [
      { id: 't1', direction: 'upload', name: 'backup-foto.zip', path: '\\Archivio\\backup-foto.zip', size: 4_294_967_296, transferred: 1_812_000_000, status: 'running', speedBps: 12_400_000, etaSec: 200, chunksTotal: 3, chunksDone: 1, errorCode: null, createdAt: now - 400_000, updatedAt: now, retryCount: 0 },
      { id: 't2', direction: 'upload', name: 'Estate 2026.mp4', path: '\\Video\\Estate 2026.mp4', size: 1_284_512_000, transferred: 0, status: 'queued', speedBps: 0, etaSec: null, chunksTotal: 1, chunksDone: 0, errorCode: null, createdAt: now - 200_000, updatedAt: now - 200_000, retryCount: 0 },
      { id: 't3', direction: 'download', name: 'Preventivo 2026.pdf', path: '\\Documenti\\Preventivo 2026.pdf', size: 3_120_000, transferred: 3_120_000, status: 'completed', speedBps: 0, etaSec: null, chunksTotal: 1, chunksDone: 1, errorCode: null, createdAt: now - 3600_000, updatedAt: now - 3540_000, retryCount: 0 },
    ];
  }

  async init(): Promise<void> {
    if (this.opts.demo === 'app') {
      this.tick = setInterval(() => this.advanceTransfers(), 1000);
    }
    if (this.opts.demo === 'login') {
      await this.startQr();
    }
    this.opts.logger.info('demo', 'Mock backend ready');
  }

  async dispose(): Promise<void> {
    if (this.tick) clearInterval(this.tick);
  }

  private advanceTransfers(): void {
    let changed = false;
    for (const t of this.state.transfers) {
      if (t.status !== 'running') continue;
      changed = true;
      const step = Math.max(1_500_000, Math.floor(t.size * 0.004));
      t.transferred = Math.min(t.size, t.transferred + step);
      t.chunksDone = Math.min(t.chunksTotal, Math.floor((t.transferred / t.size) * t.chunksTotal));
      t.speedBps = step;
      t.updatedAt = Date.now();
      if (t.transferred >= t.size) {
        t.status = 'completed';
        t.speedBps = 0;
        t.etaSec = null;
        this.opts.logger.info('transfers', `Upload completed: job ${this.opts.logger.anon(t.id)}`);
      } else {
        t.etaSec = Math.max(1, Math.ceil((t.size - t.transferred) / t.speedBps));
      }
    }
    if (changed) this.opts.broadcast('transfers', [...this.state.transfers]);
  }

  async appInfo(): Promise<NodeInfo> {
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
      winfspVersion: this.state.drive.driverVersion,
      rcloneVersion: '1.76.0',
      testMode: this.opts.testMode,
      systemLanguage: this.opts.systemLanguage,
    };
  }

  async openExternal(kind: 'manual' | 'license' | 'telegramApi' | 'projectPage' | 'thirdParty'): Promise<void> {
    this.opts.logger.info('app', `openExternal requested: ${kind}`);
  }

  async openDocs(kind: 'manual' | 'install' | 'security'): Promise<void> {
    this.opts.logger.info('app', `openDocs requested: ${kind}`);
  }

  async openDataDir(): Promise<void> {
    this.opts.logger.info('app', 'openDataDir requested');
  }
  async openLogDir(): Promise<void> {
    this.opts.logger.info('app', 'openLogDir requested');
  }
  async quit(): Promise<void> {
    this.opts.logger.info('app', 'quit requested');
  }

  authState(): AuthState {
    return { ...this.state.auth };
  }

  private emitAuth(patch: Partial<AuthState>): void {
    this.state.auth = { ...this.state.auth, ...patch };
    this.opts.broadcast('auth', this.authState());
  }

  async startQr(): Promise<void> {
    if (this.opts.demo === 'app') return;
    this.qrToken++;
    const token = `siderale-demo-${this.qrToken}-${Date.now()}`;
    let dataUrl = '';
    try {
      dataUrl = await QRCode.toDataURL(`tg://login?token=${Buffer.from(token).toString('base64url')}`, {
        margin: 1,
        width: 480,
        errorCorrectionLevel: 'M',
        color: { dark: '#071022', light: '#EAF6FF' },
      });
    } catch (error) {
      this.opts.logger.error('auth', 'QR generation failed', error);
    }
    this.emitAuth({ phase: 'qr', qrDataUrl: dataUrl, qrExpiresAt: Date.now() + 30_000, errorCode: null, errorDetail: null });
  }

  async cancelAuth(): Promise<void> {
    this.emitAuth({ phase: 'logged_out', qrDataUrl: null, qrExpiresAt: null });
  }

  async phone(phone: string): Promise<void> {
    if (!/^\+?[0-9 ]{7,20}$/.test(phone)) {
      this.emitAuth({ phase: 'phone', errorCode: 'E_PHONE_INVALID' });
      return;
    }
    const digits = phone.replace(/\D/g, '');
    this.emitAuth({
      phase: 'code',
      phoneMasked: `+${digits.slice(0, 2)} ${'•'.repeat(Math.max(2, digits.length - 4))} ${digits.slice(-2)}`,
      errorCode: null,
    });
  }

  async code(code: string): Promise<void> {
    if (code.replace(/\D/g, '').length < 5) {
      this.emitAuth({ phase: 'code', errorCode: 'E_CODE_INVALID' });
      return;
    }
    if (code === '55555') {
      this.emitAuth({ phase: 'password', needsPassword: true, errorCode: null });
      return;
    }
    this.emitAuth({ phase: 'online', account: DEMO_ACCOUNT, qrDataUrl: null, errorCode: null });
  }

  async password(password: string): Promise<void> {
    if (password.length < 3) {
      this.emitAuth({ phase: 'password', errorCode: 'E_PASSWORD_INVALID' });
      return;
    }
    this.emitAuth({ phase: 'online', account: DEMO_ACCOUNT, needsPassword: false, errorCode: null });
  }

  async logout(): Promise<void> {
    this.emitAuth({ phase: 'logged_out', account: null, qrDataUrl: null });
    this.state.drive = { ...this.state.drive, mounted: false, letter: null, mode: 'unmounted' };
    this.opts.broadcast('drive', this.state.drive);
  }

  account(): AccountInfo | null {
    return this.state.auth.account;
  }

  /** Test-only hook: the demo backend has no live MTProto connection to drop. */
  async debugSimulateNetworkDrop(): Promise<void> {
    this.opts.logger.info('test', 'Network drop requested (mock backend: no-op)');
  }

  settings(): Settings {
    return this.opts.settings.get();
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const next = this.opts.settings.update(patch);
    this.opts.broadcast('settings', next);
    return next;
  }

  async resetSettings(): Promise<Settings> {
    const next = this.opts.settings.reset();
    this.opts.broadcast('settings', next);
    return next;
  }

  driveStatus(): DriveStatus {
    return { ...this.state.drive };
  }

  async mount(): Promise<DriveStatus> {
    this.state.drive = { ...this.state.drive, mounted: true, letter: this.opts.settings.get().driveLetter, mode: 'winfsp', busy: false };
    this.opts.broadcast('drive', this.driveStatus());
    return this.driveStatus();
  }

  async unmount(): Promise<DriveStatus> {
    this.state.drive = { ...this.state.drive, mounted: false, letter: null, mode: 'unmounted', busy: false };
    this.opts.broadcast('drive', this.driveStatus());
    return this.driveStatus();
  }

  async installDriver(): Promise<MountSetupResult> {
    return { result: 'already_installed', errorCode: null, driverVersion: '2.2.26323' };
  }

  async openExplorer(): Promise<void> {
    this.opts.logger.info('drive', 'openExplorer requested');
  }

  async space(): Promise<SpaceInfo> {
    return {
      usedBytes: 13_314_000_000,
      limitBytes: null,
      warnBytes: this.opts.settings.get().spaceWarnBytes,
      fileCount: 1842,
      folderCount: 96,
      premium: true,
    };
  }

  async list(subPath = '\\'): Promise<IndexEntry[]> {
    const clean = subPath === '/' ? '\\' : subPath;
    if (clean === '\\' || clean === '') return [...this.demoFolders, ...this.demoFiles];
    const folder = this.demoFolders.find((f) => `\\${f.name}` === clean);
    if (!folder) return [];
    return this.demoFiles.map((f) => ({ ...f, parentId: folder.id }));
  }

  async reveal(subPath: string): Promise<void> {
    void subPath;
    this.opts.logger.info('drive', 'reveal requested');
  }

  /** Normalizes a demo path ("/Foto", "\\Foto") for the demo file table. */
  private normalizeDemoPath(input: string): string {
    let path = String(input || '/').replace(/\\/g, '/').trim();
    if (!path.startsWith('/')) path = `/${path}`;
    if (path.length > 1) path = path.replace(/\/+$/, '');
    return path;
  }

  async remove(paths: string[]): Promise<RemoveResult> {
    let removed = 0;
    const removedTokens = new Set<string>();
    for (const raw of paths) {
      const normalized = this.normalizeDemoPath(raw);
      if (normalized === '/') continue;
      const segments = normalized.split('/').filter(Boolean);
      const directFile = this.demoFiles.find(
        (file) => this.normalizeDemoPath(file.name) === normalized || normalized.endsWith(`/${file.name}`),
      );
      if (directFile && segments.length >= 1) {
        this.demoFiles = this.demoFiles.filter((file) => file.id !== directFile.id);
        removedTokens.add(directFile.name.toLowerCase());
        removed += 1;
        continue;
      }
      const folder = this.demoFolders.find((entry) => this.normalizeDemoPath(entry.name) === normalized);
      if (!folder) continue;
      // Recursive: the demo folder owns the files shown under it.
      for (const file of this.demoFiles) removedTokens.add(file.name.toLowerCase());
      this.demoFolders = this.demoFolders.filter((entry) => entry.id !== folder.id);
      removedTokens.add(folder.name.toLowerCase());
      removed += 1;
    }
    if (removedTokens.size > 0) {
      this.state.transfers = this.state.transfers.filter((transfer) => {
        const normalized = this.normalizeDemoPath(transfer.path).toLowerCase();
        const name = transfer.name.toLowerCase();
        return !removedTokens.has(name) && ![...removedTokens].some((token) => token.length > 1 && normalized.includes(token));
      });
      this.opts.broadcast('transfers', this.transfers());
    }
    return { removed, pending: 0 };
  }

  async deletionState(): Promise<DeletionState> {
    return { pending: 0, lastError: null };
  }

  transfers(): TransferRecord[] {
    return this.state.transfers.map((t) => ({ ...t }));
  }

  private findTransfer(id: string): TransferRecord | undefined {
    return this.state.transfers.find((t) => t.id === id);
  }

  async pauseTransfer(id: string): Promise<void> {
    const t = this.findTransfer(id);
    if (t && (t.status === 'running' || t.status === 'queued')) {
      t.status = 'paused';
      t.speedBps = 0;
      this.opts.broadcast('transfers', this.transfers());
    }
  }

  async resumeTransfer(id: string): Promise<void> {
    const t = this.findTransfer(id);
    if (t && t.status === 'paused') {
      t.status = 'running';
      this.opts.broadcast('transfers', this.transfers());
    }
  }

  async cancelTransfer(id: string): Promise<void> {
    const t = this.findTransfer(id);
    if (t && t.status !== 'completed') {
      t.status = 'canceled';
      t.speedBps = 0;
      this.opts.broadcast('transfers', this.transfers());
    }
  }

  async clearTransfers(): Promise<void> {
    this.state.transfers = this.state.transfers.filter((t) => t.status !== 'completed' && t.status !== 'canceled');
    this.opts.broadcast('transfers', this.transfers());
  }

  async deleteTransfer(id: string): Promise<void> {
    const transfer = this.findTransfer(id);
    if (!transfer) return;
    if (transfer.status === 'running' || transfer.status === 'queued' || transfer.status === 'paused') {
      transfer.status = 'canceled';
      transfer.speedBps = 0;
    }
    this.state.transfers = this.state.transfers.filter((entry) => entry.id !== id);
    // Demo uploads are removed together with their virtual file/demo entry.
    if (transfer.direction === 'upload') {
      this.demoFiles = this.demoFiles.filter((file) => file.name.toLowerCase() !== transfer.name.toLowerCase());
      this.demoFolders = this.demoFolders.filter((folder) => folder.name.toLowerCase() !== transfer.name.toLowerCase());
    }
    this.opts.broadcast('transfers', this.transfers());
  }

  syncState(): SyncState {
    return { ...this.state.sync };
  }

  async syncChannels(): Promise<SyncChannel[]> {
    return DEMO_SYNC.map((c) => ({ ...c }));
  }

  async selectSyncChannels(ids: string[]): Promise<SyncChannel[]> {
    const set = new Set(ids);
    const channels = DEMO_SYNC.map((c) => ({ ...c, selected: set.has(c.id) }));
    this.state.sync = { ...this.state.sync, selectedCount: channels.filter((c) => c.selected).length };
    this.opts.broadcast('sync', this.syncState());
    await this.updateSettings({ syncChannelIds: ids, syncEnabled: ids.length > 0 });
    return channels;
  }

  async rescanSync(): Promise<void> {
    this.state.sync = { ...this.state.sync, scanning: true };
    this.opts.broadcast('sync', this.syncState());
    await new Promise((r) => setTimeout(r, 3500));
    this.state.sync = { ...this.state.sync, scanning: false, indexedMessages: 5124, lastScanAt: Date.now() };
    this.opts.broadcast('sync', this.syncState());
  }

  /** Demo backend: benign fake on-demand check (nothing to pull/push). */
  async checkForChanges(): Promise<SyncCheckResult> {
    const online = this.state.auth.phase === 'online';
    return { merged: false, generation: 1, online };
  }

  async logs(filter?: { level?: string; search?: string }): Promise<LogEntry[]> {
    return this.opts.logger.list(filter);
  }

  async clearLogs(): Promise<void> {
    this.opts.logger.clear();
    this.opts.broadcast('logs', []);
  }

  async clearLogsAndHistory(): Promise<void> {
    this.state.transfers = this.state.transfers.filter(
      (transfer) => transfer.status !== 'completed' && transfer.status !== 'canceled' && transfer.status !== 'failed',
    );
    await this.opts.logger.clearAll();
    this.opts.broadcast('logs', []);
    this.opts.broadcast('transfers', this.transfers());
  }

  async exportLogs(): Promise<string> {
    return this.opts.logger.exportTo(path.join(this.opts.logsDir, `siderale-logs-${Date.now()}.txt`));
  }

  securityState(): SecurityState {
    return { ...this.state.security };
  }

  async enableEncryption(passphrase: string): Promise<SecurityState> {
    if (passphrase.length < 8) throw new Error('E_PASSPHRASE_WEAK');
    this.state.security = {
      encryptionEnabled: true,
      passphraseSet: true,
      recoveryExported: false,
      keyFingerprint: 'AB12 CD34 EF56 7890',
      locked: false,
    };
    await this.updateSettings({ encryptionEnabled: true });
    return this.securityState();
  }

  async unlockVault(): Promise<SecurityState> {
    return this.securityState();
  }

  async disableEncryption(passphrase: string): Promise<SecurityState> {
    if (!(await this.verifyPassphrase(passphrase))) throw new Error('E_PASSPHRASE_WRONG');
    this.state.security = {
      encryptionEnabled: false,
      passphraseSet: false,
      recoveryExported: false,
      keyFingerprint: null,
      locked: false,
    };
    await this.updateSettings({ encryptionEnabled: false });
    return this.securityState();
  }

  async exportRecovery(): Promise<string> {
    const file = path.join(this.opts.dataDir, 'SideraleDrive-RecoveryKey.json');
    fs.writeFileSync(file, JSON.stringify({ demo: true, createdAt: new Date().toISOString() }, null, 2));
    this.state.security = { ...this.state.security, recoveryExported: true };
    return file;
  }

  async exportRecoveryTo(targetPath: string): Promise<import('../../shared/types').RecoveryExportInfo> {
    const target = path.resolve(targetPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify({ demo: true, createdAt: new Date().toISOString() }, null, 2));
    this.state.security = { ...this.state.security, recoveryExported: true };
    return { path: target, replacedOldFile: false };
  }

  async hasLegacyRecovery(): Promise<boolean> {
    return false;
  }

  async moveLegacyRecoveryTo(): Promise<boolean> {
    return false;
  }

  async deleteLegacyRecovery(): Promise<boolean> {
    return false;
  }

  async verifyPassphrase(passphrase: string): Promise<boolean> {
    return passphrase.length >= 8;
  }

  async keyFingerprint(): Promise<string | null> {
    return this.state.security.keyFingerprint;
  }

  async credentialsState(): Promise<CredentialsState> {
    return { configured: false, source: 'none', apiIdMasked: null, buildHasKey: false };
  }

  async setCredentials(): Promise<CredentialsState> {
    return this.credentialsState();
  }

  async clearCredentials(): Promise<CredentialsState> {
    return this.credentialsState();
  }

  async onboarding(): Promise<OnboardingState> {
    return { completed: true, encryptionChoiceMade: true };
  }

  async completeOnboarding(): Promise<void> {
    /* noop in demo */
  }
}
