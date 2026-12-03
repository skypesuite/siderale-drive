// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Global application state: bootstraps the renderer, subscribes to every
 * backend event, owns the effective language, toasts and confirm dialogs.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { createTranslator, isMessageKey, resolveLanguage } from '../i18n';
import type { Lang, MessageKey, TranslateFn, TranslateParams } from '../i18n';
import { errorText, extractErrorCode } from '../lib/errors';
import { copyText, usePrefersReducedMotion } from '../lib/hooks';
import { driveDeletionState } from '../lib/api-compat';
import type { DeletionStateInfo } from '../lib/api-compat';
import type {
  AuthState,
  CredentialsState,
  DriveStatus,
  LogEntry,
  NodeInfo,
  OnboardingState,
  SecurityState,
  Settings,
  SpaceInfo,
  SyncChannel,
  SyncState,
  TransferRecord,
} from '../../shared/types';
import type { SideraleApi } from '../../shared/ipc';

const GIB = 1024 ** 3;

/** Local mirror of the main-process defaults, used before settings load. */
const FALLBACK_SETTINGS: Settings = {
  language: 'auto',
  driveLetter: 'S',
  autoMount: true,
  startWithWindows: false,
  minimizeToTray: true,
  cacheMaxBytes: 8 * GIB,
  stagingMaxBytes: 24 * GIB,
  uploadConcurrency: 1,
  downloadConcurrency: 2,
  speedLimitKBps: 0,
  spaceWarnBytes: 50 * GIB,
  encryptionEnabled: false,
  channelTitle: 'Siderale Drive',
  topLevelChannelsEnabled: false,
  syncEnabled: false,
  syncChannelIds: [],
  deviceName: '',
  apiSource: 'none',
  apiId: null,
  reduceMotion: false,
};

const FALLBACK_AUTH: AuthState = {
  phase: 'starting',
  account: null,
  qrDataUrl: null,
  qrExpiresAt: null,
  phoneMasked: null,
  errorCode: null,
  errorDetail: null,
  needsPassword: false,
};

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  id: number;
  resolve: (confirmed: boolean) => void;
}

export interface AppContextValue {
  ready: boolean;
  bootError: string | null;
  api: SideraleApi | null;
  lang: Lang;
  t: TranslateFn;
  motionReduced: boolean;
  info: NodeInfo | null;
  auth: AuthState;
  settings: Settings;
  drive: DriveStatus | null;
  space: SpaceInfo | null;
  transfers: TransferRecord[];
  sync: SyncState | null;
  channels: SyncChannel[];
  credentials: CredentialsState | null;
  security: SecurityState | null;
  onboarding: OnboardingState | null;
  logs: LogEntry[];
  /** Background deletion queue: pending remote deletions and last error. */
  deletion: DeletionStateInfo | null;
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>;
  resetSettings: () => Promise<boolean>;
  refreshDrive: () => Promise<void>;
  refreshTransfers: () => Promise<void>;
  refreshSync: () => Promise<void>;
  refreshLogs: () => Promise<void>;
  refreshCredentials: () => Promise<void>;
  refreshSecurity: () => Promise<void>;
  refreshDeletion: () => Promise<void>;
  /** Replaces the cached security state, e.g. right after a successful unlock. */
  applySecurity: (next: SecurityState) => void;
  completeOnboarding: (encryptionEnabled: boolean) => Promise<void>;
  toast: (kind: ToastKind, title: string, message?: string) => void;
  dismissToast: (id: number) => void;
  toasts: ToastItem[];
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (confirmed: boolean) => void;
  pendingConfirm: PendingConfirm | null;
  copy: (value: string, label?: string) => Promise<void>;
  run: <T>(operation: Promise<T>, errorTitle?: string) => Promise<T | undefined>;
  errorMessage: (error: unknown) => string;
}

const AppContext = createContext<AppContextValue | null>(null);

/** Accesses the application state; throws when used outside the provider. */
export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside <AppStateProvider>');
  return context;
}

function hasSideraleApi(): boolean {
  return typeof window !== 'undefined' && Boolean(window.siderale);
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [info, setInfo] = useState<NodeInfo | null>(null);
  const [auth, setAuth] = useState<AuthState>(FALLBACK_AUTH);
  const [settings, setSettings] = useState<Settings>(FALLBACK_SETTINGS);
  const [drive, setDrive] = useState<DriveStatus | null>(null);
  const [space, setSpace] = useState<SpaceInfo | null>(null);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [sync, setSync] = useState<SyncState | null>(null);
  const [channels, setChannels] = useState<SyncChannel[]>([]);
  const [credentials, setCredentials] = useState<CredentialsState | null>(null);
  const [security, setSecurity] = useState<SecurityState | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [deletion, setDeletion] = useState<DeletionStateInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const toastId = useRef(1);
  const confirmId = useRef(1);
  const apiRef = useRef<SideraleApi | null>(hasSideraleApi() ? window.siderale : null);

  const prefersReducedMotion = usePrefersReducedMotion();

  // The main process is the only reliable source for the Windows UI language
  // (navigator.language reports en-US in Electron), so `auto` prefers the
  // `systemLanguage` exposed by NodeInfo and only falls back to the navigator.
  const systemLanguage =
    info?.systemLanguage ?? (typeof navigator === 'undefined' ? 'en' : navigator.language);

  const lang = useMemo(() => resolveLanguage(settings.language, systemLanguage), [settings.language, systemLanguage]);
  const t = useMemo(() => createTranslator(lang), [lang]);
  const motionReduced = prefersReducedMotion || settings.reduceMotion;

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (kind: ToastKind, title: string, message?: string) => {
      const id = toastId.current++;
      setToasts((current) => [...current.slice(-4), { id, kind, title, message }]);
      window.setTimeout(() => dismissToast(id), kind === 'error' ? 7000 : 4500);
    },
    [dismissToast],
  );

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      const id = confirmId.current++;
      setPendingConfirm({ ...options, id, resolve });
    });
  }, []);

  const resolveConfirm = useCallback((confirmed: boolean) => {
    setPendingConfirm((current) => {
      current?.resolve(confirmed);
      return null;
    });
  }, []);

  const copy = useCallback(
    async (value: string, label?: string) => {
      const ok = await copyText(value);
      if (ok) toast('success', t('toast.copied'), label);
      else toast('error', t('toast.copyFailed'));
    },
    [t, toast],
  );

  const errorMessage = useCallback((error: unknown) => errorText(error, lang), [lang]);

  const run = useCallback(
    async <T,>(operation: Promise<T>, errorTitle?: string): Promise<T | undefined> => {
      try {
        return await operation;
      } catch (error) {
        toast('error', errorTitle ?? t('toast.actionFailed'), errorText(error, lang));
        return undefined;
      }
    },
    [lang, t, toast],
  );

  const loadAppData = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    const [driveResult, spaceResult, transfersResult, syncResult, channelsResult, deletionResult] =
      await Promise.allSettled([
        api.drive.status(),
        api.drive.space(),
        api.transfers.list(),
        api.sync.state(),
        api.sync.channels(),
        driveDeletionState(api),
      ]);
    if (driveResult.status === 'fulfilled') setDrive(driveResult.value);
    if (spaceResult.status === 'fulfilled') setSpace(spaceResult.value);
    if (transfersResult.status === 'fulfilled') setTransfers(transfersResult.value);
    if (syncResult.status === 'fulfilled') setSync(syncResult.value);
    if (channelsResult.status === 'fulfilled') setChannels(channelsResult.value);
    if (deletionResult.status === 'fulfilled') setDeletion(deletionResult.value);
  }, []);

  // Initial bootstrap: everything the shell needs before the first paint.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) {
      setBootError('window.siderale is not available');
      setReady(true);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [loadedSettings, loadedInfo, loadedAuth, loadedOnboarding, loadedCredentials, loadedSecurity] =
          await Promise.all([
            api.settings.get(),
            api.app.info(),
            api.auth.state(),
            api.onboarding.get(),
            api.credentials.state(),
            api.security.state(),
          ]);
        if (cancelled) return;
        setSettings(loadedSettings);
        setInfo(loadedInfo);
        setAuth(loadedAuth);
        setOnboarding(loadedOnboarding);
        setCredentials(loadedCredentials);
        setSecurity(loadedSecurity);
        if (loadedAuth.phase === 'online') await loadAppData();
      } catch (error) {
        if (!cancelled) setBootError(errorText(error, 'it'));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAppData]);

  // Backend event subscriptions.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    const unsubscribers: Array<() => void> = [];

    unsubscribers.push(
      api.on('auth', (next) => {
        setAuth(next);
        if (next.phase === 'online') void loadAppData();
      }),
    );
    unsubscribers.push(
      api.on('drive', (next) => {
        setDrive(next);
        // A drive event can follow a background deletion: refresh the queue.
        void driveDeletionState(api)
          .then(setDeletion)
          .catch(() => {});
      }),
    );
    unsubscribers.push(api.on('space', (next) => setSpace(next)));
    unsubscribers.push(api.on('transfers', (next) => setTransfers(next)));
    unsubscribers.push(api.on('sync', (next) => setSync(next)));
    unsubscribers.push(api.on('settings', (next) => setSettings(next)));
    unsubscribers.push(api.on('logs', (next) => setLogs(next)));
    unsubscribers.push(
      api.on('toast', (event) => {
        const key = event.messageKey;
        const message = isMessageKey(key) ? t(key as MessageKey, event.params as TranslateParams) : key;
        const titles: Record<string, MessageKey> = {
          success: 'toast.title.success',
          info: 'toast.title.info',
          warning: 'toast.title.warning',
          error: 'toast.title.error',
        };
        toast(event.kind, t(titles[event.kind] ?? 'toast.title.info'), message);
      }),
    );

    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [loadAppData, t, toast]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>): Promise<boolean> => {
      const api = apiRef.current;
      if (!api) return false;
      try {
        const next = await api.settings.update(patch);
        setSettings(next);
        return true;
      } catch (error) {
        toast('error', t('settings.updateError'), errorText(error, lang));
        return false;
      }
    },
    [lang, t, toast],
  );

  const resetSettings = useCallback(async (): Promise<boolean> => {
    const api = apiRef.current;
    if (!api) return false;
    try {
      const next = await api.settings.reset();
      setSettings(next);
      toast('success', t('settings.advanced.resetToast'));
      return true;
    } catch (error) {
      toast('error', t('settings.resetError'), errorText(error, lang));
      return false;
    }
  }, [lang, t, toast]);

  const refreshDrive = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    const [driveResult, spaceResult] = await Promise.allSettled([api.drive.status(), api.drive.space()]);
    if (driveResult.status === 'fulfilled') setDrive(driveResult.value);
    if (spaceResult.status === 'fulfilled') setSpace(spaceResult.value);
  }, []);

  const refreshTransfers = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      setTransfers(await api.transfers.list());
    } catch {
      /* the live event keeps the list fresh; polling failures stay silent */
    }
  }, []);

  const refreshSync = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    const [syncResult, channelsResult] = await Promise.allSettled([api.sync.state(), api.sync.channels()]);
    if (syncResult.status === 'fulfilled') setSync(syncResult.value);
    if (channelsResult.status === 'fulfilled') setChannels(channelsResult.value);
  }, []);

  const refreshLogs = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      setLogs(await api.logs.list());
    } catch {
      /* log polling failures must never surface as toasts */
    }
  }, []);

  const refreshCredentials = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      setCredentials(await api.credentials.state());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshSecurity = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      setSecurity(await api.security.state());
    } catch {
      /* ignore */
    }
  }, []);

  const applySecurity = useCallback((next: SecurityState) => {
    setSecurity(next);
  }, []);

  const refreshDeletion = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      setDeletion(await driveDeletionState(api));
    } catch {
      /* the pending banner must never surface a toast for a failed poll */
    }
  }, []);

  // Light polling only while there is something to wait for: the deletion queue
  // is drained in the background, so poll every 4 s until `pending` reaches 0.
  const pendingDeletions = deletion?.pending ?? 0;
  useEffect(() => {
    if (pendingDeletions <= 0) return;
    const id = window.setInterval(() => {
      void refreshDeletion();
    }, 4000);
    return () => window.clearInterval(id);
  }, [pendingDeletions, refreshDeletion]);

  const completeOnboarding = useCallback(
    async (encryptionEnabled: boolean) => {
      const api = apiRef.current;
      if (!api) return;
      try {
        await api.onboarding.complete(encryptionEnabled);
        setOnboarding({ completed: true, encryptionChoiceMade: true });
        await refreshSecurity();
      } catch (error) {
        toast('error', t('toast.actionFailed'), errorText(error, lang));
      }
    },
    [lang, refreshSecurity, t, toast],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      bootError,
      api: apiRef.current,
      lang,
      t,
      motionReduced,
      info,
      auth,
      settings,
      drive,
      space,
      transfers,
      sync,
      channels,
      credentials,
      security,
      onboarding,
      logs,
      deletion,
      updateSettings,
      resetSettings,
      refreshDrive,
      refreshTransfers,
      refreshSync,
      refreshLogs,
      refreshCredentials,
      refreshSecurity,
      refreshDeletion,
      applySecurity,
      completeOnboarding,
      toast,
      dismissToast,
      toasts,
      confirm,
      resolveConfirm,
      pendingConfirm,
      copy,
      run,
      errorMessage,
    }),
    [
      ready,
      bootError,
      lang,
      t,
      motionReduced,
      info,
      auth,
      settings,
      drive,
      space,
      transfers,
      sync,
      channels,
      credentials,
      security,
      onboarding,
      logs,
      deletion,
      updateSettings,
      resetSettings,
      refreshDrive,
      refreshTransfers,
      refreshSync,
      refreshLogs,
      refreshCredentials,
      refreshSecurity,
      refreshDeletion,
      applySecurity,
      completeOnboarding,
      toast,
      dismissToast,
      toasts,
      confirm,
      resolveConfirm,
      pendingConfirm,
      copy,
      run,
      errorMessage,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** Re-exported helper for components that only need the language-aware formatters. */
export type { Lang, MessageKey };
