// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Real `TelegramService` backed by GramJS (the official MTProto client used by
 * Telegram clients). It owns the auth life-cycle (QR code primary, phone code
 * fallback, two-step password), the DPAPI session vault hand-off, the
 * `TelegramRemoteStore` and the connection monitor.
 *
 * Security notes:
 *  - API credentials are only ever obtained through `resolveCredentials()`; no
 *    api_id/api_hash literal is compiled into this file.
 *  - Phone numbers, login codes, passwords, session strings and api_hash values
 *    are never logged: every outbound log line goes through `scrubForLog`.
 *  - The only persisted secret is the StringSession, and only inside the
 *    injected `SessionVault` (DPAPI encrypted by the application).
 */

import os from 'node:os';
import QRCode from 'qrcode';
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions';
import { Logger } from 'telegram/extensions';
import type { LogLevel } from 'telegram/extensions/Logger';
import type { AuthPhase, AuthState } from '../../../shared/types';
import type { RemoteStore } from '../../engine/remote';
import {
  emptyAuthState,
  type TelegramCredentials,
  type TelegramService as TelegramServiceContract,
  type TelegramServiceOptions,
} from './contract';
import {
  TELEGRAM_ERROR_CODES,
  TEST_DC_ENV,
  buildAccountInfo,
  buildQrLoginUrl,
  mapTelegramError,
  maskPhone,
  normalizeDeviceName,
  normalizePhone,
  normalizeTestDataCenter,
  scrubForLog,
  type TelegramErrorInfo,
} from './helpers';
import { TelegramRemoteStore } from './remote-store';

/** Kept in sync with package.json; the service has no appVersion option. */
const APP_VERSION = '1.0.0';
const MONITOR_INTERVAL_MS = 4000;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;
const CONNECT_ATTEMPTS = 4;
const AUTH_OPERATION_TIMEOUT_MS = 45_000;
const LOGOUT_TIMEOUT_MS = 8000;
const DISCONNECT_TIMEOUT_MS = 3000;

type LogLevelName = 'debug' | 'info' | 'warn' | 'error';

interface QrFlow {
  id: number;
  canceled: boolean;
}

interface PasswordWaiter {
  resolve(password: string): void;
  reject(error: unknown): void;
}

interface PhoneFlow {
  phoneNumber: string;
  phoneCodeHash: string;
  isCodeViaApp: boolean;
  needsPassword: boolean;
  startedAt: number;
}

/** Internal sentinel used to unwind a cancelled GramJS auth loop. */
class AuthAbortedError extends Error {
  constructor() {
    super('AUTH_ABORTED');
    this.name = 'AuthAbortedError';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function withTimeout<T>(operation: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('E_TIMEOUT')), ms);
    operation.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Bridges GramJS' internal logger into the application log (never leaks payloads). */
class GramJsLogBridge extends Logger {
  private readonly sink: (level: LogLevelName, message: string) => void;

  constructor(sink: (level: LogLevelName, message: string) => void) {
    super();
    this.sink = sink;
    this.setLevel('warn' as LogLevel);
  }

  override log(level: LogLevel, message: string, color: string): void {
    void color;
    const name = String(level);
    if (name === 'error') this.sink('error', `gramjs: ${message}`);
    else if (name === 'warn') this.sink('warn', `gramjs: ${message}`);
  }
}

export class TelegramService implements TelegramServiceContract {
  private auth: AuthState = emptyAuthState('starting');
  private credentials: TelegramCredentials | null = null;
  private client: TelegramClient | null = null;
  private session: StringSession | null = null;
  private remoteStore: TelegramRemoteStore | null = null;
  private account = null as AuthState['account'];

  private activeQr: QrFlow | null = null;
  private pendingPassword: PasswordWaiter | null = null;
  private phoneFlow: PhoneFlow | null = null;
  private flowSequence = 0;

  private monitor: NodeJS.Timeout | null = null;
  private reconnecting = false;
  private disconnectedTicks = 0;
  private handlingSessionExpiry = false;

  private loggingOut = false;
  private disposed = false;

  constructor(private readonly options: TelegramServiceOptions) {}

  // ------------------------------------------------------------ life-cycle --

  async init(): Promise<void> {
    if (this.disposed) return;
    this.transition({ phase: 'starting' });
    const credentials = await this.resolveCredentials();
    if (!credentials) {
      this.transition({
        phase: 'error',
        errorCode: TELEGRAM_ERROR_CODES.noApiKey,
        errorDetail: 'Telegram API credentials are not configured.',
      });
      this.safeLog('warn', 'Telegram layer disabled: no API credentials configured');
      return;
    }
    // GramJS only keeps the StringSession in memory: `options.dataDir` is
    // reserved for future scratch files, never for sessions.
    this.transition({ phase: 'logged_out' });
    this.safeLog('info', 'Telegram service initialised');
  }

  /** Tries to reuse the saved DPAPI-protected session without any interaction. */
  async restore(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.account && this.client?.connected) return true;
    const credentials = await this.ensureCredentials();
    if (!credentials) return false;

    let savedSession: string | null = null;
    try {
      savedSession = await this.options.session.load();
    } catch (error) {
      this.safeLog('warn', `Unable to read Telegram session vault: ${mapTelegramError(error).code}`);
      savedSession = null;
    }
    if (!savedSession) {
      this.transition({ phase: 'logged_out', errorCode: null, errorDetail: null });
      return false;
    }

    this.transition({ phase: 'connecting' });
    try {
      const client = await this.recreateClient(savedSession);
      await this.connectClient(client);
      const me = await client.getMe();
      await this.persistSession();
      const account = buildAccountInfo(me);
      this.account = account;
      this.remoteStore = null;
      this.transition({
        phase: 'online',
        account,
        phoneMasked: account.phoneMasked,
        errorCode: null,
        errorDetail: null,
        needsPassword: false,
      });
      this.startMonitor();
      this.safeLog('info', `Telegram session restored (account ${account.id})`);
      return true;
    } catch (error) {
      const info = mapTelegramError(error);
      if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) {
        await this.handleSessionExpired(info);
        return false;
      }
      if (info.code === TELEGRAM_ERROR_CODES.network) {
        this.transition({
          phase: 'offline',
          account: null,
          errorCode: info.code,
          errorDetail: info.detail,
          needsPassword: false,
        });
        this.safeLog('warn', 'Telegram restore failed: network unavailable (saved session kept)');
        return false;
      }
      this.transition({
        phase: 'error',
        account: null,
        errorCode: info.code,
        errorDetail: info.detail,
        needsPassword: false,
      });
      this.safeLog('warn', `Telegram restore failed: ${info.code}`);
      return false;
    }
  }

  authState(): AuthState {
    return this.cloneAuthState();
  }

  isOnline(): boolean {
    return this.auth.phase === 'online' && this.client !== null && Boolean(this.client.connected);
  }

  remote(): RemoteStore {
    if (!this.isOnline() || !this.client) throw new Error(TELEGRAM_ERROR_CODES.notAuthenticated);
    if (!this.remoteStore) {
      const client = this.client;
      this.remoteStore = new TelegramRemoteStore(client, {
        onLog: (level, message) => this.safeLog(level, message),
        onFloodWait: (seconds, operation) => this.notifyFloodWait(seconds, operation),
        isPremium: () => this.account?.premium === true,
        interChunkDelayMs: 300,
      });
    }
    return this.remoteStore;
  }

  // -------------------------------------------------------------- QR login --

  async startQrLogin(): Promise<void> {
    if (this.disposed) return;
    if (this.account && this.isOnline()) {
      this.transition({ phase: 'online', account: this.account });
      return;
    }
    const credentials = await this.ensureCredentials();
    if (!credentials) return;
    this.abortQrFlow();
    this.phoneFlow = null;
    let client: TelegramClient;
    try {
      client = await this.ensureConnectedClient();
    } catch (error) {
      await this.reportAuthError('start-qr', error, 'qr');
      return;
    }
    // The client may already be authorised (e.g. restore failed on the network
    // but the session key is valid): reuse it instead of starting a QR loop.
    if (await this.tryReuseAuthorization(client)) return;
    const flow: QrFlow = { id: ++this.flowSequence, canceled: false };
    this.activeQr = flow;
    this.transition({
      phase: 'qr',
      account: null,
      qrDataUrl: null,
      qrExpiresAt: null,
      phoneMasked: null,
      errorCode: null,
      errorDetail: null,
      needsPassword: false,
    });
    this.safeLog('info', 'Starting Telegram QR login');
    void this.runQrFlow(flow, client, credentials);
  }

  /**
   * Stops any in-flight login. Safe to call at any time; when no login is
   * running it simply resets a logged-out state.
   */
  async cancelLogin(): Promise<void> {
    if (this.disposed || this.loggingOut) return;
    const phoneFlow = this.phoneFlow;
    this.abortQrFlow();
    this.phoneFlow = null;
    this.rejectPasswordWaiter(new AuthAbortedError());
    if (phoneFlow) void this.cancelPhoneCodeQuietly(phoneFlow);
    if (this.account) {
      this.transition({ phase: this.isOnline() ? 'online' : 'offline', account: this.account });
      return;
    }
    if (this.client) {
      try {
        await withTimeout(this.client.disconnect(), DISCONNECT_TIMEOUT_MS);
      } catch {
        /* best effort: cancelling must never block */
      }
    }
    this.transition({ phase: 'logged_out', account: null, errorCode: null, errorDetail: null, needsPassword: false });
    this.safeLog('info', 'Telegram login cancelled');
  }

  private async runQrFlow(flow: QrFlow, client: TelegramClient, credentials: TelegramCredentials): Promise<void> {
    try {
      const user = await client.signInUserWithQrCode(
        { apiId: credentials.apiId, apiHash: credentials.apiHash },
        {
          qrCode: async ({ token, expires }) => {
            if (this.isFlowStale(flow)) throw new AuthAbortedError();
            const dataUrl = await this.renderQrDataUrl(token);
            if (this.isFlowStale(flow)) throw new AuthAbortedError();
            const expiresInSeconds = Math.max(1, Math.floor(expires));
            this.transition({
              phase: 'qr',
              account: null,
              qrDataUrl: dataUrl,
              qrExpiresAt: Date.now() + expiresInSeconds * 1000,
              phoneMasked: null,
              errorCode: null,
              errorDetail: null,
              needsPassword: false,
            });
            this.safeLog('debug', `QR login token generated (valid for ${expiresInSeconds}s)`);
          },
          password: async () => this.waitForPassword(flow),
          onError: async (error: unknown) => this.onQrFlowError(flow, error),
        },
      );
      // A successful QR sign-in is honoured even if the user pressed cancel
      // meanwhile (the scan already happened and the session exists).
      await this.completeLogin(user);
    } catch (error) {
      if (error instanceof AuthAbortedError || this.isFlowStale(flow)) {
        this.safeLog('debug', 'QR login loop stopped');
        return;
      }
      await this.reportAuthError('qr-login', error, 'qr');
    } finally {
      if (this.activeQr?.id === flow.id) this.activeQr = null;
      this.dropPasswordWaiter();
    }
  }

  private async onQrFlowError(flow: QrFlow, error: unknown): Promise<boolean> {
    if (error instanceof AuthAbortedError || flow.canceled) return true;
    const info = mapTelegramError(error);
    if (info.code === TELEGRAM_ERROR_CODES.passwordInvalid) {
      // Let the GramJS password loop ask us for another password.
      this.transition({
        phase: 'password',
        account: null,
        errorCode: info.code,
        errorDetail: info.detail,
        needsPassword: true,
      });
      return false;
    }
    if (info.code === TELEGRAM_ERROR_CODES.passwordNeeded) return false;
    await this.reportAuthError('qr-login', error, 'qr');
    return true;
  }

  private waitForPassword(flow: QrFlow): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (flow.canceled) {
        reject(new AuthAbortedError());
        return;
      }
      this.rejectPasswordWaiter(new AuthAbortedError());
      this.pendingPassword = { resolve, reject };
      // Preserve a previously emitted error code so the UI can show
      // "wrong password" until the user submits a new one.
      this.patchAuth({ phase: 'password', needsPassword: true, qrDataUrl: null, qrExpiresAt: null });
      this.safeLog('info', 'Telegram two-step verification required');
    });
  }

  private async renderQrDataUrl(token: Buffer): Promise<string> {
    return QRCode.toDataURL(buildQrLoginUrl(token), {
      margin: 1,
      width: 480,
      errorCorrectionLevel: 'M',
      color: { dark: '#071022', light: '#EAF6FF' },
    });
  }

  private isFlowStale(flow: QrFlow): boolean {
    return flow.canceled || this.activeQr?.id !== flow.id;
  }

  // ----------------------------------------------------------- phone login --

  async submitPhone(phone: string): Promise<void> {
    if (this.disposed) return;
    if (this.account && this.isOnline()) {
      this.transition({ phase: 'online', account: this.account });
      return;
    }
    const normalized = normalizePhone(phone);
    if (!normalized) {
      this.transition({
        phase: 'phone',
        account: null,
        phoneMasked: maskPhone(phone),
        errorCode: TELEGRAM_ERROR_CODES.phoneInvalid,
        errorDetail: 'Invalid phone number format',
        needsPassword: false,
      });
      return;
    }
    const credentials = await this.ensureCredentials();
    if (!credentials) return;
    this.abortQrFlow();
    this.phoneFlow = null;
    this.transition({ phase: 'connecting', account: null, phoneMasked: maskPhone(normalized) });
    let client: TelegramClient;
    try {
      client = await this.ensureConnectedClient();
    } catch (error) {
      const info = await this.reportAuthError('send-code', error, 'phone');
      this.patchAuth({ phase: 'phone', phoneMasked: maskPhone(normalized), errorCode: info.code, errorDetail: info.detail });
      return;
    }
    if (await this.tryReuseAuthorization(client)) return;
    try {
      const result = await this.withOperationTimeout(
        client.sendCode({ apiId: credentials.apiId, apiHash: credentials.apiHash }, normalized),
      );
      this.phoneFlow = {
        phoneNumber: normalized,
        phoneCodeHash: result.phoneCodeHash,
        isCodeViaApp: result.isCodeViaApp,
        needsPassword: false,
        startedAt: Date.now(),
      };
      this.transition({
        phase: 'code',
        account: null,
        phoneMasked: maskPhone(normalized),
        errorCode: null,
        errorDetail: null,
        needsPassword: false,
      });
      this.safeLog(
        'info',
        `Telegram login code requested (${result.isCodeViaApp ? 'in-app' : 'SMS'}) for ${maskPhone(normalized)}`,
      );
    } catch (error) {
      const info = await this.reportAuthError('send-code', error, 'phone');
      this.patchAuth({ phase: 'phone', phoneMasked: maskPhone(normalized), errorCode: info.code, errorDetail: info.detail });
    }
  }

  async submitCode(code: string): Promise<void> {
    if (this.disposed) return;
    const flow = this.phoneFlow;
    if (!flow) {
      this.transition({
        phase: 'code',
        account: null,
        errorCode: 'E_AUTH_FLOW',
        errorDetail: 'No login code was requested',
        needsPassword: false,
      });
      return;
    }
    const trimmed = code.trim().replace(/[\s-]/g, '');
    if (!/^\d{3,8}$/.test(trimmed)) {
      this.transition({
        phase: 'code',
        account: null,
        phoneMasked: maskPhone(flow.phoneNumber),
        errorCode: TELEGRAM_ERROR_CODES.codeInvalid,
        errorDetail: 'Invalid code format',
        needsPassword: false,
      });
      return;
    }
    const credentials = await this.ensureCredentials();
    if (!credentials) return;
    let client: TelegramClient;
    try {
      client = await this.ensureConnectedClient();
    } catch (error) {
      const info = await this.reportAuthError('sign-in', error, 'code');
      this.patchAuth({ phase: 'code', phoneMasked: maskPhone(flow.phoneNumber), errorCode: info.code, errorDetail: info.detail });
      return;
    }
    this.patchAuth({ phase: 'connecting', phoneMasked: maskPhone(flow.phoneNumber), errorCode: null, errorDetail: null });
    try {
      // GramJS' staged phone flow cannot use `client.signInUser`: that helper
      // calls `sendCode` again (a new code!) and `UserAuthParams` has no
      // phoneCodeHash field. `auth.SignIn` is the canonical second step.
      const result = await this.withOperationTimeout(
        client.invoke(
          new Api.auth.SignIn({
            phoneNumber: flow.phoneNumber,
            phoneCodeHash: flow.phoneCodeHash,
            phoneCode: trimmed,
          }),
        ),
      );
      if (result instanceof Api.auth.Authorization) {
        this.phoneFlow = null;
        await this.completeLogin(result.user);
        return;
      }
      if (result instanceof Api.auth.AuthorizationSignUpRequired) {
        if (!this.options.allowTestAccountSignUp) {
          this.phoneFlow = null;
          this.transition({
            phase: 'error',
            account: null,
            errorCode: 'E_ACCOUNT_NOT_FOUND',
            errorDetail: 'Registration is required: Siderale Drive needs an existing Telegram account.',
            needsPassword: false,
          });
          return;
        }
        // Test-DC only (SIDERALE_TELEGRAM_TEST_DC=1 + SIDERALE_TEST_SIGNUP=1):
        // official test numbers (99966XYYYY) need a sign-up on first login.
        try {
          const signUp = await this.withOperationTimeout(
            client.invoke(
              new Api.auth.SignUp({
                phoneNumber: flow.phoneNumber,
                phoneCodeHash: flow.phoneCodeHash,
                firstName: 'Siderale',
                lastName: 'Test',
              }),
            ),
          );
          if (signUp instanceof Api.auth.Authorization) {
            this.phoneFlow = null;
            this.safeLog('info', 'Telegram test account signed up (test DC only)');
            await this.completeLogin(signUp.user);
            return;
          }
        } catch (error) {
          const info = mapTelegramError(error);
          if (info.floodWaitSeconds !== null) this.notifyFloodWait(info.floodWaitSeconds, 'sign-up');
          this.transition({
            phase: 'code',
            account: null,
            phoneMasked: maskPhone(flow.phoneNumber),
            errorCode: info.code,
            errorDetail: info.detail,
            needsPassword: false,
          });
          this.safeLog('warn', `Telegram test sign-up failed: ${info.code}`);
          return;
        }
        await this.reportAuthError('sign-up', new Error('E_UNEXPECTED_AUTH_RESULT'), 'code');
        return;
      }
      await this.reportAuthError('sign-in', new Error('E_UNEXPECTED_AUTH_RESULT'), 'code');
    } catch (error) {
      const info = mapTelegramError(error);
      if (info.code === TELEGRAM_ERROR_CODES.passwordNeeded) {
        flow.needsPassword = true;
        this.transition({
          phase: 'password',
          account: null,
          phoneMasked: maskPhone(flow.phoneNumber),
          errorCode: null,
          errorDetail: null,
          needsPassword: true,
        });
        this.safeLog('info', 'Telegram two-step verification required');
        return;
      }
      if (info.floodWaitSeconds !== null) this.notifyFloodWait(info.floodWaitSeconds, 'sign-in');
      this.transition({
        phase: 'code',
        account: null,
        phoneMasked: maskPhone(flow.phoneNumber),
        errorCode: info.code,
        errorDetail: info.detail,
        needsPassword: false,
      });
      this.safeLog('warn', `Telegram sign-in failed: ${info.code}`);
    }
  }

  async submitPassword(password: string): Promise<void> {
    if (this.disposed) return;
    const value = password ?? '';
    if (value.length === 0) {
      this.patchAuth({
        phase: this.auth.phase === 'password' ? 'password' : this.auth.phase,
        errorCode: TELEGRAM_ERROR_CODES.passwordInvalid,
        errorDetail: 'Empty password',
        needsPassword: true,
      });
      return;
    }
    const waiter = this.pendingPassword;
    if (waiter) {
      this.pendingPassword = null;
      this.patchAuth({ phase: 'connecting', needsPassword: true, errorCode: null, errorDetail: null });
      waiter.resolve(value);
      return;
    }
    const flow = this.phoneFlow;
    if (!flow || !flow.needsPassword) {
      this.patchAuth({
        errorCode: 'E_AUTH_FLOW',
        errorDetail: 'No password prompt is pending',
        needsPassword: false,
      });
      return;
    }
    const credentials = await this.ensureCredentials();
    if (!credentials) return;
    let client: TelegramClient;
    try {
      client = await this.ensureConnectedClient();
    } catch (error) {
      await this.reportAuthError('password', error, 'password');
      return;
    }
    this.patchAuth({ phase: 'connecting', needsPassword: true, errorCode: null, errorDetail: null });
    let stopped: TelegramErrorInfo | null = null;
    try {
      const user = await this.withOperationTimeout(
        client.signInWithPassword(
          { apiId: credentials.apiId, apiHash: credentials.apiHash },
          {
            password: async () => value,
            onError: async (error: unknown) => {
              const info = mapTelegramError(error);
              if (info.floodWaitSeconds !== null) this.notifyFloodWait(info.floodWaitSeconds, 'password');
              this.transition({
                phase: 'password',
                account: null,
                phoneMasked: maskPhone(flow.phoneNumber),
                errorCode: info.code,
                errorDetail: info.detail,
                needsPassword: true,
              });
              stopped = info;
              return true;
            },
          },
        ),
      );
      this.phoneFlow = null;
      await this.completeLogin(user);
    } catch (error) {
      if (stopped !== null) return;
      await this.reportAuthError('password', error, 'password');
    }
  }

  // --------------------------------------------------------------- logout ---

  async logout(): Promise<void> {
    if (this.disposed || this.loggingOut) return;
    this.loggingOut = true;
    try {
      this.stopMonitor();
      this.abortQrFlow();
      this.dropPasswordWaiter();
      this.phoneFlow = null;
      await this.closeRemoteStore();
      const client = this.client;
      if (client) {
        try {
          // GramJS 2.26 has no `client.logOut()` helper: use the raw TL method.
          await withTimeout(client.invoke(new Api.auth.LogOut()), LOGOUT_TIMEOUT_MS);
        } catch (error) {
          this.safeLog('warn', `Server-side logout unavailable (${mapTelegramError(error).code}); clearing local session`);
        }
        try {
          await withTimeout(client.disconnect(), DISCONNECT_TIMEOUT_MS);
        } catch {
          /* ignore: the local session is cleared below regardless */
        }
      }
      this.client = null;
      this.session = null;
      this.account = null;
      await this.clearVaultSafe();
      if (!this.disposed) this.transition({ phase: 'logged_out', account: null, errorCode: null, errorDetail: null, needsPassword: false });
      this.safeLog('info', 'Telegram session terminated');
    } finally {
      this.loggingOut = false;
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.stopMonitor();
    this.abortQrFlow();
    this.dropPasswordWaiter();
    this.phoneFlow = null;
    await this.closeRemoteStore();
    const client = this.client;
    this.client = null;
    this.session = null;
    this.account = null;
    if (client) {
      try {
        await withTimeout(client.disconnect(), DISCONNECT_TIMEOUT_MS);
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * Test harness only (requires `testMode: true`): drops the MTProto connection
   * so the normal monitor/backoff path emits `offline` and reconnects. It never
   * logs out, never clears the session and is not exposed through IPC.
   */
  async simulateConnectionDrop(): Promise<void> {
    if (!this.options.testMode) throw new Error('E_NOT_TEST_MODE');
    const client = this.client;
    if (!client) return;
    this.safeLog('warn', 'Test hook: simulating Telegram connection drop');
    try {
      await withTimeout(client.disconnect(), DISCONNECT_TIMEOUT_MS);
    } catch {
      /* the monitor below will still observe the disconnection */
    }
    // Emit the offline state immediately so tests/harness observe the real
    // offline -> online transition even if GramJS reconnects quickly.
    if (this.auth.phase === 'online') {
      this.disconnectedTicks = 2;
      this.transition({
        phase: 'offline',
        account: this.account,
        errorCode: TELEGRAM_ERROR_CODES.network,
        errorDetail: 'Connection to Telegram lost',
        needsPassword: false,
      });
    }
    await this.monitorTick().catch(() => undefined);
  }

  // ------------------------------------------------------------ internals ---

  private async completeLogin(user: Api.TypeUser): Promise<void> {
    if (this.disposed || this.loggingOut) return;
    const client = this.client;
    if (!client) return;
    this.phoneFlow = null;
    this.activeQr = null;
    this.dropPasswordWaiter();
    let self: Api.TypeUser = user;
    try {
      self = await client.getMe();
    } catch (error) {
      this.safeLog('warn', `Unable to fetch own profile after login: ${mapTelegramError(error).code}`);
    }
    await this.persistSession();
    const account = buildAccountInfo(self);
    this.account = account;
    this.remoteStore = null;
    this.transition({
      phase: 'online',
      account,
      phoneMasked: account.phoneMasked,
      qrDataUrl: null,
      qrExpiresAt: null,
      errorCode: null,
      errorDetail: null,
      needsPassword: false,
    });
    this.startMonitor();
    this.safeLog('info', `Telegram session established (account ${account.id})`);
  }

  /**
   * Reuses an already-authorised GramJS session (e.g. when `restore()` failed on
   * a transient network error but the stored auth key is still valid).
   */
  private async tryReuseAuthorization(client: TelegramClient): Promise<boolean> {
    if (this.account && this.isOnline()) return true;
    try {
      if (!(await client.checkAuthorization())) return false;
      const me = await client.getMe();
      await this.persistSession();
      const account = buildAccountInfo(me);
      this.account = account;
      this.remoteStore = null;
      this.transition({
        phase: 'online',
        account,
        phoneMasked: account.phoneMasked,
        qrDataUrl: null,
        qrExpiresAt: null,
        errorCode: null,
        errorDetail: null,
        needsPassword: false,
      });
      this.startMonitor();
      this.safeLog('info', `Reused existing Telegram authorization (account ${account.id})`);
      return true;
    } catch (error) {
      this.safeLog('debug', `Telegram authorization check failed: ${mapTelegramError(error).code}`);
      return false;
    }
  }

  private async resolveCredentials(): Promise<TelegramCredentials | null> {
    try {
      const credentials = await this.options.resolveCredentials();
      if (!credentials) return null;
      const apiId = Math.floor(credentials.apiId);
      const apiHash = typeof credentials.apiHash === 'string' ? credentials.apiHash.trim() : '';
      if (!Number.isFinite(apiId) || apiId <= 0 || apiHash.length < 8) {
        this.safeLog('warn', 'Telegram credential resolver returned malformed credentials');
        return null;
      }
      this.credentials = { apiId, apiHash };
      return this.credentials;
    } catch (error) {
      this.safeLog('warn', `Telegram credential resolver failed: ${mapTelegramError(error).code}`);
      return null;
    }
  }

  private async ensureCredentials(): Promise<TelegramCredentials | null> {
    if (this.credentials) return this.credentials;
    const credentials = await this.resolveCredentials();
    if (credentials) return credentials;
    this.transition({
      phase: 'error',
      account: null,
      errorCode: TELEGRAM_ERROR_CODES.noApiKey,
      errorDetail: 'Telegram API credentials are not configured.',
      needsPassword: false,
    });
    return null;
  }

  private buildClient(session: StringSession, credentials: TelegramCredentials): TelegramClient {
    const client = new TelegramClient(session, credentials.apiId, credentials.apiHash, {
      connectionRetries: 3,
      reconnectRetries: 5,
      retryDelay: 1000,
      autoReconnect: true,
      // Surface flood waits to the app instead of sleeping silently for up to a minute.
      floodSleepThreshold: 0,
      requestRetries: 3,
      downloadRetries: 3,
      deviceModel: normalizeDeviceName(this.options.deviceName),
      systemVersion: `${os.type()} ${os.release()}`,
      appVersion: APP_VERSION,
      langCode: 'en',
      systemLangCode: 'en',
      // Opt-in Telegram test DC (`SIDERALE_TELEGRAM_TEST_DC=1` + test API keys).
      // `testServers` alone only changes the WebSocket URLs: the forced TCP
      // endpoint below is what actually routes the harness to a test DC.
      testServers: process.env[TEST_DC_ENV] === '1' || Boolean(this.options.testDataCenter),
      baseLogger: new GramJsLogBridge((level, message) => this.safeLog(level, message)),
    });
    client.onError = async (error: Error) => {
      await this.handleClientError(error);
    };
    this.applyTestDataCenter(client);
    return client;
  }

  /**
   * Test-DC harness only: force the session to the given DC before connecting
   * (also for restored/recreated clients). Production never sets this option.
   */
  private applyTestDataCenter(client: TelegramClient): void {
    const forced = normalizeTestDataCenter(this.options.testDataCenter);
    if (!forced) {
      if (this.options.testDataCenter) this.safeLog('warn', 'Ignoring malformed test data-centre override');
      return;
    }
    client.session.setDC(forced.id, forced.address, forced.port);
    this.safeLog('info', `Telegram test DC forced: DC${forced.id} ${forced.address}:${forced.port}`);
  }

  private async ensureConnectedClient(): Promise<TelegramClient> {
    if (!this.client) {
      const credentials = await this.ensureCredentials();
      if (!credentials) throw new Error(TELEGRAM_ERROR_CODES.noApiKey);
      this.session = new StringSession('');
      this.client = this.buildClient(this.session, credentials);
    }
    const client = this.client;
    if (!client.connected) await this.connectClient(client);
    return client;
  }

  private async recreateClient(savedSession: string): Promise<TelegramClient> {
    const previous = this.client;
    this.client = null;
    this.session = null;
    if (previous) {
      try {
        await withTimeout(previous.disconnect(), DISCONNECT_TIMEOUT_MS);
      } catch {
        /* ignore */
      }
    }
    const credentials = await this.ensureCredentials();
    if (!credentials) throw new Error(TELEGRAM_ERROR_CODES.noApiKey);
    this.session = new StringSession(savedSession);
    this.client = this.buildClient(this.session, credentials);
    return this.client;
  }

  private async connectClient(client: TelegramClient): Promise<void> {
    let delay = 500;
    let lastError: unknown = new Error('E_CONNECT_FAILED');
    for (let attempt = 0; attempt < CONNECT_ATTEMPTS; attempt++) {
      if (this.disposed) throw new Error('E_DISPOSED');
      try {
        const connected = await client.connect();
        if (connected || client.connected) return;
        lastError = new Error('E_CONNECT_FAILED');
      } catch (error) {
        lastError = error;
      }
      if (attempt < CONNECT_ATTEMPTS - 1) {
        this.safeLog('debug', `Telegram connect attempt ${attempt + 1} failed; retrying in ${delay}ms`);
        await sleep(delay);
      }
      delay = Math.min(delay * 2, 8000);
    }
    throw lastError instanceof Error ? lastError : new Error('E_NETWORK');
  }

  private async persistSession(): Promise<void> {
    const sessionString = this.session?.save();
    if (!sessionString) return;
    try {
      await this.options.session.save(sessionString);
    } catch (error) {
      this.safeLog('error', `Unable to persist Telegram session in the vault: ${mapTelegramError(error).code}`);
    }
  }

  private async clearVaultSafe(): Promise<void> {
    try {
      await this.options.session.clear();
    } catch (error) {
      this.safeLog('warn', `Unable to clear the Telegram session vault: ${mapTelegramError(error).code}`);
    }
  }

  private async closeRemoteStore(): Promise<void> {
    const store = this.remoteStore;
    this.remoteStore = null;
    if (!store) return;
    try {
      await store.close();
    } catch {
      /* cache cleanup is best effort */
    }
  }

  private async cancelPhoneCodeQuietly(flow: PhoneFlow): Promise<void> {
    const client = this.client;
    if (!client?.connected) return;
    try {
      await withTimeout(
        client.invoke(new Api.auth.CancelCode({ phoneNumber: flow.phoneNumber, phoneCodeHash: flow.phoneCodeHash })),
        DISCONNECT_TIMEOUT_MS,
      );
    } catch {
      /* best effort: cancelling a login never blocks */
    }
  }

  private withOperationTimeout<T>(operation: Promise<T>): Promise<T> {
    return withTimeout(operation, AUTH_OPERATION_TIMEOUT_MS);
  }

  private abortQrFlow(): void {
    const flow = this.activeQr;
    if (flow) flow.canceled = true;
    this.activeQr = null;
    this.rejectPasswordWaiter(new AuthAbortedError());
  }

  private rejectPasswordWaiter(error: unknown): void {
    const waiter = this.pendingPassword;
    this.pendingPassword = null;
    if (!waiter) return;
    try {
      waiter.reject(error);
    } catch {
      /* already settled */
    }
  }

  private dropPasswordWaiter(): void {
    // Deliberately not settled: the owning GramJS loop has already ended.
    this.pendingPassword = null;
  }

  // ------------------------------------------------------------- auth state --

  private transition(patch: Partial<AuthState> & { phase: AuthPhase }): void {
    if (this.disposed) return;
    this.auth = { ...emptyAuthState(patch.phase), ...patch };
    this.emitAuth();
  }

  private patchAuth(patch: Partial<AuthState>): void {
    if (this.disposed) return;
    this.auth = { ...this.auth, ...patch };
    this.emitAuth();
  }

  private emitAuth(): void {
    try {
      this.options.onAuthChange(this.cloneAuthState());
    } catch {
      this.safeLog('warn', 'Telegram auth state listener failed');
    }
  }

  private cloneAuthState(): AuthState {
    return { ...this.auth, account: this.auth.account ? { ...this.auth.account } : null };
  }

  private notifyFloodWait(seconds: number, operation: string): void {
    try {
      this.options.onFloodWait(seconds, operation);
    } catch {
      /* listener errors are not fatal */
    }
  }

  private async reportAuthError(operation: string, error: unknown, fallbackPhase: AuthPhase): Promise<TelegramErrorInfo> {
    const info = mapTelegramError(error);
    if (info.floodWaitSeconds !== null) this.notifyFloodWait(info.floodWaitSeconds, operation);
    const detail = info.detail ? `: ${info.detail}` : '';
    this.safeLog('warn', `Telegram ${operation} failed (${info.code})${detail}`);
    let phase: AuthPhase = fallbackPhase;
    if (info.code === TELEGRAM_ERROR_CODES.noApiKey || info.code === TELEGRAM_ERROR_CODES.apiInvalid) phase = 'error';
    else if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) phase = 'logged_out';
    this.transition({
      phase,
      account: phase === 'offline' ? this.account : null,
      phoneMasked: this.auth.phoneMasked,
      errorCode: info.code,
      errorDetail: info.detail,
      needsPassword: false,
    });
    if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) await this.handleSessionExpired(info);
    return info;
  }

  private async handleClientError(error: Error): Promise<void> {
    const info = mapTelegramError(error);
    if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) {
      await this.handleSessionExpired(info);
      return;
    }
    this.safeLog('warn', `GramJS top-level error (${info.code})`);
  }

  private async handleSessionExpired(info: TelegramErrorInfo): Promise<void> {
    if (this.disposed || this.loggingOut || this.handlingSessionExpiry) return;
    this.handlingSessionExpiry = true;
    try {
      this.stopMonitor();
      this.abortQrFlow();
      this.dropPasswordWaiter();
      this.phoneFlow = null;
      this.account = null;
      await this.closeRemoteStore();
      const client = this.client;
      this.client = null;
      this.session = null;
      if (client) {
        try {
          await withTimeout(client.disconnect(), DISCONNECT_TIMEOUT_MS);
        } catch {
          /* ignore */
        }
      }
      await this.clearVaultSafe();
      this.transition({
        phase: 'logged_out',
        account: null,
        errorCode: TELEGRAM_ERROR_CODES.sessionExpired,
        errorDetail: info.detail ?? 'The Telegram session is no longer valid. Sign in again.',
        needsPassword: false,
      });
      this.safeLog('warn', 'Telegram session expired; local session cleared');
    } finally {
      this.handlingSessionExpiry = false;
    }
  }

  // --------------------------------------------------------------- monitor ---

  private startMonitor(): void {
    if (this.monitor !== null || this.disposed) return;
    this.disconnectedTicks = 0;
    this.monitor = setInterval(() => {
      void this.monitorTick();
    }, MONITOR_INTERVAL_MS);
    this.monitor.unref();
  }

  private stopMonitor(): void {
    if (this.monitor !== null) {
      clearInterval(this.monitor);
      this.monitor = null;
    }
    this.reconnecting = false;
    this.disconnectedTicks = 0;
  }

  private async monitorTick(): Promise<void> {
    if (this.disposed || this.loggingOut) return;
    const client = this.client;
    if (!client || !this.account) return;
    const phase = this.auth.phase;
    if (phase !== 'online' && phase !== 'offline') return;
    if (client.connected) {
      this.disconnectedTicks = 0;
      if (phase === 'offline') {
        try {
          const me = await client.getMe();
          const account = buildAccountInfo(me);
          this.account = account;
          this.transition({
            phase: 'online',
            account,
            phoneMasked: account.phoneMasked,
            errorCode: null,
            errorDetail: null,
            needsPassword: false,
          });
          this.safeLog('info', `Telegram reconnected (account ${account.id})`);
        } catch (error) {
          const info = mapTelegramError(error);
          if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) await this.handleSessionExpired(info);
        }
      }
      return;
    }
    this.disconnectedTicks += 1;
    if (phase === 'online' && this.disconnectedTicks >= 2) {
      this.transition({
        phase: 'offline',
        account: this.account,
        errorCode: TELEGRAM_ERROR_CODES.network,
        errorDetail: 'Connection to Telegram lost',
        needsPassword: false,
      });
      this.safeLog('warn', 'Telegram connection lost; reconnecting with backoff');
    }
    if (!this.reconnecting) {
      this.reconnecting = true;
      void this.reconnectLoop().finally(() => {
        this.reconnecting = false;
      });
    }
  }

  private async reconnectLoop(): Promise<void> {
    let delay = RECONNECT_BASE_MS;
    let attempt = 0;
    while (!this.disposed && !this.loggingOut) {
      const client = this.client;
      if (!client || !this.account) return;
      if (client.connected) return;
      attempt += 1;
      await sleep(delay + Math.floor(Math.random() * 250));
      if (this.disposed || this.loggingOut) return;
      if (this.client !== client) return;
      if (client.connected) return;
      try {
        const connected = await client.connect();
        if (!connected && !client.connected) {
          delay = Math.min(delay * 2, RECONNECT_MAX_MS);
          continue;
        }
        try {
          const me = await client.getMe();
          const account = buildAccountInfo(me);
          this.account = account;
          this.disconnectedTicks = 0;
          this.transition({
            phase: 'online',
            account,
            phoneMasked: account.phoneMasked,
            errorCode: null,
            errorDetail: null,
            needsPassword: false,
          });
          this.safeLog('info', `Telegram reconnected after ${attempt} attempt(s)`);
          return;
        } catch (error) {
          const info = mapTelegramError(error);
          if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) {
            await this.handleSessionExpired(info);
            return;
          }
        }
      } catch (error) {
        const info = mapTelegramError(error);
        if (info.code === TELEGRAM_ERROR_CODES.sessionExpired) {
          await this.handleSessionExpired(info);
          return;
        }
        this.safeLog('debug', `Telegram reconnect attempt ${attempt} failed (${info.code})`);
      }
      delay = Math.min(delay * 2, RECONNECT_MAX_MS);
    }
  }

  // ------------------------------------------------------------------ logs --

  private safeLog(level: LogLevelName, message: string): void {
    try {
      this.options.onLog(level, scrubForLog(message));
    } catch {
      /* logging must never break the service */
    }
  }
}

/** Convenience factory used by the main process wiring. */
export function createTelegramService(options: TelegramServiceOptions): TelegramService {
  return new TelegramService(options);
}
