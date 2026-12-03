// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import type { AccountInfo, AuthPhase, AuthState } from '../../../shared/types';
import type { RemoteStore } from '../../engine/remote';

export interface TelegramCredentials {
  apiId: number;
  apiHash: string;
}

/**
 * Persisted, DPAPI-encrypted Telegram session. Implemented by the main app
 * (safeStorage); the Telegram layer only sees plain strings in memory.
 */
export interface SessionVault {
  load(): Promise<string | null>;
  save(session: string): Promise<void>;
  clear(): Promise<void>;
}

export interface TelegramServiceOptions {
  resolveCredentials(): Promise<TelegramCredentials | null>;
  session: SessionVault;
  /** Path where GramJS may keep its own scratch files (never sessions). */
  dataDir: string;
  onAuthChange(state: AuthState): void;
  onLog(level: 'debug' | 'info' | 'warn' | 'error', message: string): void;
  /** Called when Telegram asks us to wait; the UI shows a soft notice. */
  onFloodWait(seconds: number, operation: string): void;
  /** Device model reported to Telegram (active sessions). Defaults to "Siderale Drive". */
  deviceName?: string;
  /**
   * Enables test-only hooks (`simulateConnectionDrop`). Wired from the app's
   * test mode only; never exposed through IPC or production settings.
   */
  testMode?: boolean;
  /**
   * Test-DC only (SIDERALE_TELEGRAM_TEST_DC=1 + SIDERALE_TEST_SIGNUP=1): allow
   * `auth.signUp` for the official test numbers (99966XYYYY). Off in normal use.
   */
  allowTestAccountSignUp?: boolean;
  /**
   * Test-DC harness only: force the MTProto session to this data-centre
   * endpoint before connecting (GramJS `testServers` alone only affects the
   * WebSocket URLs, not the default TCP DC). Never set in production.
   */
  testDataCenter?: { id: number; address: string; port: number };
}

export interface TelegramService {
  init(): Promise<void>;
  /** Tries to reuse the saved session without user interaction. */
  restore(): Promise<boolean>;
  authState(): AuthState;
  startQrLogin(): Promise<void>;
  cancelLogin(): Promise<void>;
  submitPhone(phone: string): Promise<void>;
  submitCode(code: string): Promise<void>;
  submitPassword(password: string): Promise<void>;
  logout(): Promise<void>;
  /** Throws E_NOT_AUTHENTICATED when no session is available. */
  remote(): RemoteStore;
  isOnline(): boolean;
  dispose(): Promise<void>;
  /**
   * Test-only: forcibly disconnects the MTProto client so the monitor/reconnect
   * path runs. Throws E_NOT_TEST_MODE when the service was not created with
   * `testMode: true`.
   */
  simulateConnectionDrop?(): Promise<void>;
}

export interface AuthUpdate {
  phase: AuthPhase;
  account?: AccountInfo | null;
  qrDataUrl?: string | null;
  qrExpiresAt?: number | null;
  phoneMasked?: string | null;
  errorCode?: string | null;
  errorDetail?: string | null;
  needsPassword?: boolean;
}

export function emptyAuthState(phase: AuthPhase = 'logged_out'): AuthState {
  return {
    phase,
    account: null,
    qrDataUrl: null,
    qrExpiresAt: null,
    phoneMasked: null,
    errorCode: null,
    errorDetail: null,
    needsPassword: false,
  };
}
