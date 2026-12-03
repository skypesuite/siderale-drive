// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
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

/** Callback used by backends to push state to every renderer. */
export type Broadcast = <K extends EventName>(event: K, payload: EventMap[K]) => void;

export interface Backend {
  init(): Promise<void>;
  dispose(): Promise<void>;

  appInfo(): Promise<NodeInfo>;
  openExternal(kind: 'manual' | 'license' | 'telegramApi' | 'projectPage' | 'thirdParty'): Promise<void>;
  openDocs(kind: 'manual' | 'install' | 'security'): Promise<void>;
  openDataDir(): Promise<void>;
  openLogDir(): Promise<void>;
  quit(): Promise<void>;

  authState(): AuthState;
  startQr(): Promise<void>;
  cancelAuth(): Promise<void>;
  phone(phone: string): Promise<void>;
  code(code: string): Promise<void>;
  password(password: string): Promise<void>;
  logout(): Promise<void>;
  account(): AccountInfo | null;

  settings(): Settings;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  resetSettings(): Promise<Settings>;

  driveStatus(): DriveStatus;
  /** Mounts the virtual drive (optionally on a specific free letter). */
  mount(letter?: string): Promise<DriveStatus>;
  unmount(): Promise<DriveStatus>;
  installDriver(): Promise<MountSetupResult>;
  openExplorer(): Promise<void>;
  space(): Promise<SpaceInfo>;
  list(path?: string): Promise<IndexEntry[]>;
  reveal(path: string): Promise<void>;
  /** Permanently deletes files/folders (recursive) by virtual path. */
  remove(paths: string[]): Promise<RemoveResult>;
  /** Pending Telegram deletions + last stable error code (privacy-safe). */
  deletionState(): Promise<DeletionState>;

  transfers(): TransferRecord[];
  pauseTransfer(id: string): Promise<void>;
  resumeTransfer(id: string): Promise<void>;
  cancelTransfer(id: string): Promise<void>;
  clearTransfers(): Promise<void>;
  /** Deletes a transfer record and, for uploads, the file it refers to. */
  deleteTransfer(id: string): Promise<void>;

  syncState(): SyncState;
  syncChannels(): Promise<SyncChannel[]>;
  selectSyncChannels(ids: string[]): Promise<SyncChannel[]>;
  rescanSync(): Promise<void>;
  /**
   * On-demand index sync ("Cerca modifiche ora"): pull the newest remote index
   * generation, merge it, push pending local changes and report the outcome.
   */
  checkForChanges(): Promise<SyncCheckResult>;

  logs(filter?: { level?: string; search?: string }): Promise<LogEntry[]>;
  clearLogs(): Promise<void>;
  /** Wipes memory + on-disk logs + transfer history (keeps pending deletions/index). */
  clearLogsAndHistory(): Promise<void>;
  exportLogs(): Promise<string>;

  securityState(): SecurityState;
  unlockVault(passphrase: string): Promise<SecurityState>;
  enableEncryption(passphrase: string): Promise<SecurityState>;
  disableEncryption(passphrase: string): Promise<SecurityState>;
  exportRecovery(): Promise<string>;
  /** User-facing export: writes exactly to the chosen path and reports a legacy data-dir file. */
  exportRecoveryTo(targetPath: string, passphrase?: string): Promise<import('../../shared/types').RecoveryExportInfo>;
  hasLegacyRecovery(): Promise<boolean>;
  moveLegacyRecoveryTo(targetPath: string): Promise<boolean>;
  deleteLegacyRecovery(): Promise<boolean>;
  verifyPassphrase(passphrase: string): Promise<boolean>;
  keyFingerprint(): Promise<string | null>;

  credentialsState(): Promise<CredentialsState>;
  setCredentials(apiId: number, apiHash: string): Promise<CredentialsState>;
  clearCredentials(): Promise<CredentialsState>;

  onboarding(): Promise<OnboardingState>;
  completeOnboarding(encryptionEnabled: boolean): Promise<void>;

  /**
   * Test harness only (never exposed through IPC): force a network drop on the
   * real Telegram client so the monitor/reconnect path is exercised. Optional so
   * MockBackend and third-party Backend implementations stay compatible.
   */
  debugSimulateNetworkDrop?(): Promise<void>;
}
