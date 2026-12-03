// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * IPC channel names and the typed API exposed by the preload bridge as
 * `window.siderale`. Keep this file in sync with src/main/ipc.ts.
 */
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
  RecoveryExportInfo,
  RemoveResult,
  SecurityState,
  Settings,
  SpaceInfo,
  SyncChannel,
  SyncCheckResult,
  SyncState,
  TransferRecord,
} from './types';

export const IPC = {
  appInfo: 'app:info',
  appOpenExternal: 'app:open-external',
  appQuit: 'app:quit',
  appOpenDocs: 'app:open-docs',
  appOpenDataDir: 'app:open-data-dir',
  appOpenLogDir: 'app:open-log-dir',
  windowMinimize: 'window:minimize',
  windowToggleMax: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',

  authState: 'auth:state',
  authStartQr: 'auth:start-qr',
  authCancel: 'auth:cancel',
  authPhone: 'auth:phone',
  authCode: 'auth:code',
  authPassword: 'auth:password',
  authLogout: 'auth:logout',
  authAccount: 'auth:account',

  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsReset: 'settings:reset',

  driveStatus: 'drive:status',
  driveMount: 'drive:mount',
  driveUnmount: 'drive:unmount',
  driveInstallDriver: 'drive:install-driver',
  driveOpenExplorer: 'drive:open-explorer',
  driveSpace: 'drive:space',
  driveList: 'drive:list',
  driveReveal: 'drive:reveal',
  /** Permanently deletes files/folders (and their Telegram data) by virtual path. */
  driveRemove: 'drive:remove',
  /** Pending count + last stable error of the remote deletion queue. */
  driveDeletionState: 'drive:deletion-state',

  transfersList: 'transfers:list',
  transfersPause: 'transfers:pause',
  transfersResume: 'transfers:resume',
  transfersCancel: 'transfers:cancel',
  transfersClear: 'transfers:clear',
  /** Deletes a transfer record and, for uploads, the file it refers to. */
  transfersDelete: 'transfers:delete',

  syncState: 'sync:state',
  syncChannels: 'sync:channels',
  syncSelect: 'sync:select',
  syncRescan: 'sync:rescan',
  syncCheck: 'sync:check',

  logsList: 'logs:list',
  logsClear: 'logs:clear',
  logsClearAll: 'logs:clear-all',
  logsExport: 'logs:export',

  securityState: 'security:state',
  securityUnlock: 'security:unlock',
  securityEnable: 'security:enable',
  securityDisable: 'security:disable',
  securityExportRecovery: 'security:export-recovery',
  securityVerify: 'security:verify',
  securityFingerprint: 'security:fingerprint',

  credentialsState: 'credentials:state',
  credentialsSet: 'credentials:set',
  credentialsClear: 'credentials:clear',

  onboardingGet: 'onboarding:get',
  onboardingComplete: 'onboarding:complete',

  testSetRoute: 'test:set-route',
} as const;

export interface SideraleApi {
  app: {
    info(): Promise<NodeInfo>;
    openExternal(kind: 'manual' | 'license' | 'telegramApi' | 'projectPage' | 'thirdParty'): Promise<void>;
    openDocs(kind: 'manual' | 'install' | 'security'): Promise<void>;
    openDataDir(): Promise<void>;
    openLogDir(): Promise<void>;
    quit(): Promise<void>;
  };
  window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<boolean>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
  };
  auth: {
    state(): Promise<AuthState>;
    startQr(): Promise<void>;
    cancel(): Promise<void>;
    phone(phone: string): Promise<void>;
    code(code: string): Promise<void>;
    password(password: string): Promise<void>;
    logout(): Promise<void>;
    account(): Promise<AccountInfo | null>;
  };
  settings: {
    get(): Promise<Settings>;
    update(patch: Partial<Settings>): Promise<Settings>;
    reset(): Promise<Settings>;
  };
  drive: {
    status(): Promise<DriveStatus>;
    mount(): Promise<DriveStatus>;
    unmount(): Promise<DriveStatus>;
    installDriver(): Promise<MountSetupResult>;
    openExplorer(): Promise<void>;
    space(): Promise<SpaceInfo>;
    list(path?: string): Promise<IndexEntry[]>;
    reveal(path: string): Promise<void>;
    /** Permanently deletes the given virtual paths (files or folders, recursive). */
    remove(paths: string[]): Promise<RemoveResult>;
    /** Pending Telegram deletions + last stable error code (never a file name). */
    deletionState(): Promise<DeletionState>;
  };
  transfers: {
    list(): Promise<TransferRecord[]>;
    pause(id: string): Promise<void>;
    resume(id: string): Promise<void>;
    cancel(id: string): Promise<void>;
    clearCompleted(): Promise<void>;
    /** Deletes one transfer record (and the file it refers to when it is an upload). */
    delete(id: string): Promise<void>;
  };
  sync: {
    state(): Promise<SyncState>;
    channels(): Promise<SyncChannel[]>;
    select(ids: string[]): Promise<SyncChannel[]>;
    rescan(): Promise<void>;
    /** On-demand "Cerca modifiche ora": pull newest remote index and push local changes. */
    check(): Promise<SyncCheckResult>;
  };
  logs: {
    list(filter?: { level?: string; search?: string }): Promise<LogEntry[]>;
    clear(): Promise<void>;
    /** Wipes in-memory log, on-disk log files and the transfer history (not pending remote deletions). */
    clearAll(): Promise<void>;
    export(): Promise<string>;
  };
  security: {
    state(): Promise<SecurityState>;
    unlock(passphrase: string): Promise<SecurityState>;
    enable(passphrase: string): Promise<SecurityState>;
    disable(passphrase: string): Promise<SecurityState>;
    exportRecovery(): Promise<RecoveryExportInfo | null>;
    verify(passphrase: string): Promise<boolean>;
    fingerprint(): Promise<string | null>;
  };
  credentials: {
    state(): Promise<CredentialsState>;
    set(apiId: number, apiHash: string): Promise<CredentialsState>;
    clear(): Promise<CredentialsState>;
  };
  onboarding: {
    get(): Promise<OnboardingState>;
    complete(encryptionEnabled: boolean): Promise<void>;
  };
  on<K extends EventName>(event: K, listener: (payload: EventMap[K]) => void): () => void;
  testMode: boolean;
}

declare global {
  interface Window {
    siderale: SideraleApi;
  }
}
