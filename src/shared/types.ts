// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Shared domain types for Siderale Drive.
 * These types are used by the main process, the preload bridge and the renderer.
 */

export type Lang = 'it' | 'en';
export type LanguageSetting = 'auto' | Lang;
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type AuthPhase =
  | 'starting'
  | 'logged_out'
  | 'qr'
  | 'phone'
  | 'code'
  | 'password'
  | 'connecting'
  | 'online'
  | 'offline'
  | 'error';

export interface AccountInfo {
  id: string;
  displayName: string;
  firstName: string;
  lastName?: string;
  username?: string | null;
  /** Masked phone number, e.g. "+39 3•• ••• 1234". Never the full number. */
  phoneMasked: string;
  premium: boolean;
  /** Hex color used for the avatar fallback. */
  avatarColor: string;
  initials: string;
}

export interface AuthState {
  phase: AuthPhase;
  account: AccountInfo | null;
  qrDataUrl: string | null;
  qrExpiresAt: number | null;
  /** Masked phone, used while waiting for the login code. */
  phoneMasked: string | null;
  errorCode: string | null;
  errorDetail: string | null;
  needsPassword: boolean;
}

export interface DriveStatus {
  mounted: boolean;
  letter: string | null;
  /** winfsp = real drive letter, unmounted = no virtual drive active. */
  mode: 'winfsp' | 'unmounted';
  driverInstalled: boolean;
  driverVersion: string | null;
  ready: boolean;
  busy: boolean;
  errorCode: string | null;
  /** Local folder where in-flight uploads are staged (shown in the UI, never secrets). */
  stagingPath: string | null;
}

export interface SpaceInfo {
  usedBytes: number;
  /** Telegram account limit, adjusted for premium accounts. */
  limitBytes: number | null;
  warnBytes: number;
  fileCount: number;
  folderCount: number;
  premium: boolean;
}

export type TransferStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface TransferRecord {
  id: string;
  direction: 'upload' | 'download';
  name: string;
  /** Virtual drive path, e.g. "\Foto\estate.jpg". */
  path: string;
  size: number;
  transferred: number;
  status: TransferStatus;
  speedBps: number;
  etaSec: number | null;
  chunksTotal: number;
  chunksDone: number;
  errorCode: string | null;
  createdAt: number;
  updatedAt: number;
  retryCount: number;
}

export interface Settings {
  language: LanguageSetting;
  driveLetter: string;
  autoMount: boolean;
  startWithWindows: boolean;
  minimizeToTray: boolean;
  /** Maximum size of the local read cache, in bytes. */
  cacheMaxBytes: number;
  /** Maximum size of the local write-back / upload staging area, in bytes. */
  stagingMaxBytes: number;
  uploadConcurrency: number;
  downloadConcurrency: number;
  /** Soft speed limit in KiB/s; 0 means no limit. */
  speedLimitKBps: number;
  spaceWarnBytes: number;
  encryptionEnabled: boolean;
  channelTitle: string;
  topLevelChannelsEnabled: boolean;
  syncEnabled: boolean;
  syncChannelIds: string[];
  deviceName: string;
  apiSource: 'bundled' | 'custom' | 'none';
  apiId: number | null;
  reduceMotion: boolean;
}

export interface LogEntry {
  id: number;
  ts: number;
  level: LogLevel;
  scope: string;
  message: string;
}

export interface SyncChannel {
  id: string;
  title: string;
  kind: 'saved' | 'channel' | 'group';
  selected: boolean;
  mediaCount: number;
  lastMessageAt: number | null;
}

export interface SyncState {
  enabled: boolean;
  scanning: boolean;
  indexedMessages: number;
  selectedCount: number;
  lastScanAt: number | null;
  errorCode: string | null;
}

/** Result of the on-demand "check for changes now" index sync action. */
export interface SyncCheckResult {
  /** True when a newer remote index generation was merged locally. */
  merged: boolean;
  /** Local index generation after the check (and after a pending local push). */
  generation: number;
  /** False when Telegram is offline: the action is a no-op. */
  online: boolean;
}

export interface CredentialsState {
  configured: boolean;
  source: 'bundled' | 'custom' | 'none';
  apiIdMasked: string | null;
  /** True when the build was produced without a bundled key. */
  buildHasKey: boolean;
}

export interface SecurityState {
  encryptionEnabled: boolean;
  passphraseSet: boolean;
  recoveryExported: boolean;
  keyFingerprint: string | null;
  /** True when encryption is enabled but the vault has not been unlocked yet. */
  locked: boolean;
}

/** Result of a user-facing recovery-key export (chosen path, never the data dir). */
export interface RecoveryExportInfo {
  path: string;
  replacedOldFile: boolean;
}

/** Result of `drive.remove(paths)`: nodes tombstoned locally + remote deletions still queued. */
export interface RemoveResult {
  /** Virtual paths removed from the local index (files + folders + descendants). */
  removed: number;
  /** Telegram messages still waiting in the persistent deletion queue. */
  pending: number;
}

/** Privacy-preserving status of the persistent remote-deletion queue. */
export interface DeletionState {
  /** Number of Telegram messages still queued for deletion (0 when everything is gone). */
  pending: number;
  /** Stable error code of the last failed deletion attempt, never a file name/path. */
  lastError: string | null;
}

export interface NodeInfo {
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  isPortable: boolean;
  dataDir: string;
  logsDir: string;
  cacheDir: string;
  winfspVersion: string | null;
  rcloneVersion: string | null;
  testMode: boolean;
  systemLanguage: 'it' | 'en';
}

export interface ToastEvent {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  messageKey: string;
  params?: Record<string, string | number>;
}

export interface OnboardingState {
  completed: boolean;
  encryptionChoiceMade: boolean;
}

export interface IndexEntry {
  id: string;
  parentId: string | null;
  name: string;
  type: 'file' | 'folder';
  size: number;
  mtime: number;
  sha256: string | null;
  encrypted: boolean;
  status: 'ready' | 'uploading' | 'pending' | 'error';
  chunks: number;
  kind: 'image' | 'video' | 'audio' | 'document' | 'archive' | 'other' | 'folder';
}

export interface MountSetupResult {
  result: 'started' | 'declined' | 'failed' | 'already_installed';
  errorCode: string | null;
  driverVersion: string | null;
}

/** Event map used by the renderer subscription API. */
export interface EventMap {
  auth: AuthState;
  drive: DriveStatus;
  space: SpaceInfo;
  transfers: TransferRecord[];
  logs: LogEntry[];
  sync: SyncState;
  settings: Settings;
  toast: ToastEvent;
}

export type EventName = keyof EventMap;
