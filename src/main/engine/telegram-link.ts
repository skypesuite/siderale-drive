// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Pure coordination between the Telegram auth state and the rest of the drive.
 *
 * The `TelegramService` is created lazily and can be re-created (credentials or
 * device-name change, reconnect after a network loss, session expiry). Every
 * engine component only knows the stable `RemoteProxy`: the proxy is attached to
 * the current live `RemoteStore` exactly when the Telegram account is online and
 * throws `E_NOT_AUTHENTICATED` otherwise.
 *
 * `TelegramLink` owns the online/offline state machine and makes it idempotent
 * and race-free:
 *  - auth phase `online` attaches the store BEFORE any channel/mount work,
 *  - `offline` / `error` / `logged_out` detach and stop the engines once,
 *  - repeated or concurrent `online` notifications share a single activation,
 *  - an activation that finishes after a disconnect can never leave a stale
 *    store attached.
 *
 * No Electron, filesystem, GramJS or socket imports: this module is unit-tested
 * directly (`tests/unit/telegram-link.test.ts`).
 */

import type { AuthPhase, AuthState } from '../../shared/types';
import type { RemoteStore } from './remote';

export type TelegramLinkReason = 'offline' | 'error' | 'logged_out' | 'restart' | 'dispose';

export type TelegramLinkLogLevel = 'debug' | 'info' | 'warn' | 'error';

function errorCodeOf(error: unknown): string {
  if (error instanceof Error) {
    const match = /^(E_[A-Z_]+)/.exec(error.message);
    if (match?.[1]) return match[1];
    return error.message.slice(0, 80) || 'E_UNKNOWN';
  }
  return 'E_UNKNOWN';
}

/**
 * Stable `RemoteStore` facade. Engine components (provider, transfers,
 * index-sync) receive this proxy once and keep using it across login/logout/
 * reconnect cycles.
 */
export class RemoteProxy implements RemoteStore {
  private current: RemoteStore | null = null;

  /** Attaches (or clears) the live store. */
  attach(store: RemoteStore | null): void {
    this.current = store;
  }

  /** True when a live store is attached. */
  isAttached(): boolean {
    return this.current !== null;
  }

  private get store(): RemoteStore {
    if (!this.current) throw new Error('E_NOT_AUTHENTICATED');
    return this.current;
  }

  ensureDriveChannel(...args: Parameters<RemoteStore['ensureDriveChannel']>) {
    return this.store.ensureDriveChannel(...args);
  }
  createFolderChannel(...args: Parameters<RemoteStore['createFolderChannel']>) {
    return this.store.createFolderChannel(...args);
  }
  fileLimitBytes() {
    return this.store.fileLimitBytes();
  }
  uploadBuffer(...args: Parameters<RemoteStore['uploadBuffer']>) {
    return this.store.uploadBuffer(...args);
  }
  uploadFile(...args: Parameters<RemoteStore['uploadFile']>) {
    return this.store.uploadFile(...args);
  }
  downloadRange(...args: Parameters<RemoteStore['downloadRange']>) {
    return this.store.downloadRange(...args);
  }
  downloadAll(...args: Parameters<RemoteStore['downloadAll']>) {
    return this.store.downloadAll(...args);
  }
  deleteMessages(...args: Parameters<RemoteStore['deleteMessages']>) {
    return this.store.deleteMessages(...args);
  }
  listChannels() {
    return this.store.listChannels();
  }
  listIndexMessages(...args: Parameters<RemoteStore['listIndexMessages']>) {
    return this.store.listIndexMessages(...args);
  }
  uploadIndex(...args: Parameters<RemoteStore['uploadIndex']>) {
    return this.store.uploadIndex(...args);
  }
  downloadIndexMessage(...args: Parameters<RemoteStore['downloadIndexMessage']>) {
    return this.store.downloadIndexMessage(...args);
  }
  listSyncMedia(...args: Parameters<RemoteStore['listSyncMedia']>) {
    return this.store.listSyncMedia(...args);
  }
  close() {
    return this.store.close();
  }
}

export interface TelegramLinkOptions {
  /** The stable proxy handed to the engine. */
  proxy: RemoteProxy;
  /** Resolves the live store for the current authenticated session; may throw. */
  resolveRemote(): RemoteStore;
  /** Runs once per successful attach, before any channel/mount work. */
  activate(remote: RemoteStore): Promise<void> | void;
  /** Runs once when an attached link goes away. */
  deactivate(reason: TelegramLinkReason): void;
  log?(level: TelegramLinkLogLevel, message: string): void;
}

/**
 * Auth-state -> remote-store state machine. `handleAuthState` is safe to call
 * from the Telegram service callback: it never throws and always returns the
 * in-flight activation promise for the current online session.
 */
export class TelegramLink {
  private readonly proxy: RemoteProxy;
  private readonly options: TelegramLinkOptions;

  private epoch = 0;
  private attached = false;
  private attachCount = 0;
  private activation: Promise<void> | null = null;
  private lastPhase: AuthPhase = 'starting';
  private disposed = false;

  constructor(options: TelegramLinkOptions) {
    this.options = options;
    this.proxy = options.proxy;
  }

  /** True when the proxy currently points at a live remote store. */
  isAttached(): boolean {
    return this.attached && this.proxy.isAttached();
  }

  /** Last auth phase seen by the link (diagnostics/tests). */
  authPhase(): AuthPhase {
    return this.lastPhase;
  }

  /**
   * Single entry point for `TelegramService.onAuthChange`. Online starts (or
   * joins) the activation; every other phase detaches and stops the engines.
   */
  handleAuthState(state: Pick<AuthState, 'phase'>): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const phase = state.phase;
    this.lastPhase = phase;
    if (phase === 'online') return this.ensureOnline();
    const reason: TelegramLinkReason = phase === 'logged_out' ? 'logged_out' : phase === 'error' ? 'error' : 'offline';
    this.detach(reason);
    return Promise.resolve();
  }

  /**
   * Attaches the remote store once. Concurrent or repeated calls while the same
   * session is online share the running activation (no duplicate
   * ensureDriveChannel/mount work).
   */
  ensureOnline(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.lastPhase !== 'online') return Promise.resolve();
    if (this.activation) {
      if (this.isAttached()) return this.activation;
      // An online notification arrived while a previous activation was still
      // unwinding after a disconnect: run again only after it settles.
      return this.activation.then(() => this.ensureOnline());
    }
    if (this.isAttached()) return Promise.resolve();
    this.epoch += 1;
    const runEpoch = this.epoch;
    const run = this.runActivation(runEpoch);
    this.activation = run;
    void run.finally(() => {
      if (this.activation === run) this.activation = null;
    });
    return run;
  }

  /** Detaches immediately and stops the engines at most once per attach. */
  detach(reason: TelegramLinkReason): void {
    this.epoch += 1;
    const wasActive = this.attached;
    this.attached = false;
    this.proxy.attach(null);
    if (!wasActive) return;
    try {
      this.options.deactivate(reason);
    } catch (error) {
      this.log('warn', `Telegram deactivate listener failed (${errorCodeOf(error)})`);
    }
    this.log('info', `Telegram remote store detached (${reason})`);
  }

  /** Waits for the current activation (used for deterministic startup/restart). */
  waitForIdle(): Promise<void> {
    return this.activation ? this.activation.catch(() => undefined) : Promise.resolve();
  }

  /** Terminal teardown: detaches and refuses any further online notifications. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detach('dispose');
  }

  private async runActivation(epoch: number): Promise<void> {
    let remote: RemoteStore;
    try {
      remote = this.options.resolveRemote();
    } catch (error) {
      this.log('warn', `Telegram is online but the remote store is unavailable (${errorCodeOf(error)})`);
      return;
    }
    if (this.disposed || epoch !== this.epoch || this.lastPhase !== 'online') return;
    // Attach BEFORE any ensureDriveChannel/mount work can run.
    this.proxy.attach(remote);
    this.attached = true;
    this.attachCount += 1;
    // Stable markers grepped by the 1.0.1 live-test harness.
    this.log('info', this.attachCount === 1 ? 'Telegram storage attached' : 'Telegram storage reattached');
    try {
      await this.options.activate(remote);
    } catch (error) {
      this.log('warn', `Telegram activation failed (${errorCodeOf(error)})`);
      if (epoch === this.epoch) this.detach('error');
      return;
    }
    if (epoch !== this.epoch || this.lastPhase !== 'online') {
      // A disconnect raced with the activation: never leave a stale store.
      this.proxy.attach(null);
      this.attached = false;
    }
  }

  private log(level: TelegramLinkLogLevel, message: string): void {
    try {
      this.options.log?.(level, message);
    } catch {
      /* logging must never break the link */
    }
  }
}
