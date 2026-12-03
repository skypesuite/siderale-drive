// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Renderer-side adapters for the Siderale Drive 1.1.0 backend API.
 *
 * The main process and the preload bridge are owned by another workstream; the
 * shared `SideraleApi` type may therefore lag behind the runtime contract while
 * the two are developed in parallel. This module is the single place where the
 * renderer "casts" to the 1.1.0 surface, so pages stay fully typed and no shared
 * file has to be edited from the renderer workstream.
 *
 * Contract (backend 1.1.0):
 *  - `drive.remove(paths)`           -> `{ removed, pending }`
 *  - `drive.deletionState()`         -> `{ pending, lastError }`
 *  - `transfers.delete(id)`          -> `void`
 *  - `logs.clearAll()`               -> `void`
 *  - `security.exportRecovery()`     -> `{ path, replacedOldFile? } | null`
 */
import type { SideraleApi } from '../../shared/ipc';

export interface DriveRemoveResult {
  /** Items deleted synchronously from the local index. */
  removed: number;
  /** Items whose remote (Telegram) deletion is still queued/retrying. */
  pending: number;
}

export interface DeletionStateInfo {
  pending: number;
  lastError: string | null;
}

export interface ExportRecoveryResult {
  /** Absolute path chosen by the user in the native Save dialog. */
  path: string;
  /** True when an old recovery file in the app data folder was moved/removed. */
  replacedOldFile?: boolean;
}

interface DriveApi11 {
  remove(paths: string[]): Promise<DriveRemoveResult>;
  deletionState(): Promise<DeletionStateInfo>;
}

interface TransfersApi11 {
  delete(id: string): Promise<void>;
}

interface LogsApi11 {
  clearAll(): Promise<void>;
  clear(): Promise<void>;
}

interface SecurityApi11 {
  exportRecovery(): Promise<ExportRecoveryResult | string | null>;
}

/** Rearm the vault lock prompt from anywhere in the renderer. */
export const UNLOCK_PROMPT_EVENT = 'siderale:unlock-prompt';

function driveApi(api: SideraleApi): DriveApi11 {
  return api.drive as unknown as DriveApi11;
}

function transfersApi(api: SideraleApi): TransfersApi11 {
  return api.transfers as unknown as TransfersApi11;
}

function securityApi(api: SideraleApi): SecurityApi11 {
  return api.security as unknown as SecurityApi11;
}

function knownError(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : 0;
}

/** Deletes every given drive path; folders are removed recursively by main. */
export async function driveRemove(api: SideraleApi, paths: string[]): Promise<DriveRemoveResult> {
  const drive = driveApi(api);
  if (typeof drive.remove !== 'function') throw new Error('E_NOT_SUPPORTED');
  const result = await drive.remove(paths);
  return {
    removed: knownError(result?.removed),
    pending: knownError(result?.pending),
  };
}

/** Returns how many deletions are still queued in the background. */
export async function driveDeletionState(api: SideraleApi): Promise<DeletionStateInfo> {
  const drive = driveApi(api);
  if (typeof drive.deletionState !== 'function') return { pending: 0, lastError: null };
  const result = await drive.deletionState();
  const lastError = typeof result?.lastError === 'string' && result.lastError.trim().length > 0
    ? result.lastError.trim()
    : null;
  return { pending: knownError(result?.pending), lastError };
}

/** Deletes a transfer and its partial data (main stops it when still running). */
export async function transfersDelete(api: SideraleApi, id: string): Promise<void> {
  const transfers = transfersApi(api);
  if (typeof transfers.delete !== 'function') throw new Error('E_NOT_SUPPORTED');
  await transfers.delete(id);
}

/**
 * Clears the log and the event history. Uses the 1.1.0 `clearAll` channel and
 * falls back to the legacy `clear` when an older build answers.
 */
export async function logsClearAll(api: SideraleApi): Promise<void> {
  const logs = api.logs as unknown as LogsApi11;
  if (typeof logs.clearAll === 'function') {
    await logs.clearAll();
    return;
  }
  await logs.clear();
}

/**
 * Exports the recovery key through the native Save dialog. `null` means the
 * user cancelled: that is not an error and must not raise a toast.
 * Older backends returned a plain string; it is normalised here.
 */
export async function securityExportRecovery(api: SideraleApi): Promise<ExportRecoveryResult | null> {
  const security = securityApi(api);
  const result = await security.exportRecovery();
  if (result === null || result === undefined) return null;
  if (typeof result === 'string') {
    return result.trim().length > 0 ? { path: result } : null;
  }
  if (typeof result.path !== 'string' || result.path.trim().length === 0) return null;
  return {
    path: result.path,
    replacedOldFile: result.replacedOldFile === true,
  };
}
