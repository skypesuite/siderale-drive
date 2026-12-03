// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Settings page: section navigation plus cards for general behaviour, drive,
 * performance, encryption, sync, API credentials and advanced actions.
 */
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/AppState';
import type { MessageKey } from '../i18n';
import { formatBytes, formatDateTime, formatNumber, formatSpeed } from '../lib/format';
import { Icon } from '../lib/icons';
import type { IconName } from '../lib/icons';
import type { Settings } from '../../shared/types';
import {
  Button,
  Chip,
  PageHeader,
  SectionCard,
  Select,
  SettingRow,
  Stepper,
  TextField,
  Toggle,
  cx,
} from '../components/ui';
import { Modal } from '../components/Modal';
import {
  UNLOCK_PROMPT_EVENT,
  logsClearAll,
  securityExportRecovery,
} from '../lib/api-compat';

type SectionId = 'account' | 'general' | 'drive' | 'performance' | 'security' | 'sync' | 'advanced';

const SECTIONS: Array<{ id: SectionId; label: MessageKey; icon: IconName }> = [
  { id: 'account', label: 'settings.section.account', icon: 'user' },
  { id: 'general', label: 'settings.section.general', icon: 'settings' },
  { id: 'drive', label: 'settings.section.drive', icon: 'drive' },
  { id: 'performance', label: 'settings.section.performance', icon: 'activity' },
  { id: 'security', label: 'settings.section.security', icon: 'shield' },
  { id: 'sync', label: 'settings.section.sync', icon: 'sync' },
  { id: 'advanced', label: 'settings.section.advanced', icon: 'server' },
];

const GIB = 1024 ** 3;
const DRIVE_LETTERS = 'EFGHIJKLMNOPQRSTUVWXYZ'.split('');
const CACHE_PRESETS = [2, 4, 8, 16, 32].map((value) => value * GIB);
const STAGING_PRESETS = [8, 16, 24, 32, 64].map((value) => value * GIB);
const SPEED_PRESETS = [0, 256, 512, 1024, 2048, 4096, 8192];
const WARN_PRESETS = [10, 25, 50, 100, 250, 500].map((value) => value * GIB);

const STRENGTH_KEYS: MessageKey[] = [
  'settings.security.strength.weak',
  'settings.security.strength.fair',
  'settings.security.strength.good',
  'settings.security.strength.strong',
];

function passphraseStrength(value: string): number {
  if (!value) return 0;
  let score = 1;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) || /[^A-Za-z0-9]/.test(value)) score += 1;
  return Math.min(4, score);
}

function StrengthMeter({ value }: { value: number }) {
  const { t } = useApp();
  const label = value > 0 ? t(STRENGTH_KEYS[Math.min(STRENGTH_KEYS.length, value) - 1] ?? 'settings.security.strength.weak') : '—';
  return (
    <div className="strength" aria-live="polite">
      <div className="strength__bars" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <span key={step} className={cx('strength__bar', value >= step && 'is-on', `strength__bar--${step}`)} />
        ))}
      </div>
      <span className="strength__label">
        {t('settings.security.strength')}: {label}
      </span>
    </div>
  );
}

export function SettingsPage() {
  const {
    t,
    lang,
    api,
    auth,
    drive,
    settings,
    info,
    security,
    credentials,
    sync,
    updateSettings,
    resetSettings,
    refreshSecurity,
    refreshCredentials,
    refreshLogs,
    run,
    toast,
    confirm,
    errorMessage,
  } = useApp();

  const [section, setSection] = useState<SectionId>('general');
  const [channelTitle, setChannelTitle] = useState(settings.channelTitle);
  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [apiId, setApiId] = useState(settings.apiId ? String(settings.apiId) : '');
  const [apiHash, setApiHash] = useState('');
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const [savingCredentials, setSavingCredentials] = useState(false);

  const [encryptModal, setEncryptModal] = useState<'enable' | 'disable' | 'export' | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [exportingRecovery, setExportingRecovery] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  const encryptionOn = Boolean(settings.encryptionEnabled || security?.encryptionEnabled);
  const strength = useMemo(() => passphraseStrength(passphrase), [passphrase]);

  useEffect(() => setChannelTitle(settings.channelTitle), [settings.channelTitle]);
  useEffect(() => setDeviceName(settings.deviceName), [settings.deviceName]);
  useEffect(() => setApiId(settings.apiId ? String(settings.apiId) : ''), [settings.apiId]);

  const update = (patch: Partial<Settings>) => {
    void updateSettings(patch);
  };

  const closeSecurityModal = () => {
    setEncryptModal(null);
    setPassphrase('');
    setPassphraseConfirm('');
    setSecurityError(null);
  };

  const submitEnable = async () => {
    if (!api) return;
    if (passphrase.length < 8) {
      setSecurityError(t('settings.security.tooWeak'));
      return;
    }
    if (passphrase !== passphraseConfirm) {
      setSecurityError(t('settings.security.mismatch'));
      return;
    }
    setSecurityBusy(true);
    const result = await run(api.security.enable(passphrase), t('error.op.encryptionEnable'));
    setSecurityBusy(false);
    if (!result) return;
    closeSecurityModal();
    await refreshSecurity();
    toast('success', t('settings.security.enabledToast'));
  };

  const submitDisable = async () => {
    if (!api) return;
    if (passphrase.length === 0) {
      setSecurityError(t('settings.security.passphraseWrong'));
      return;
    }
    setSecurityBusy(true);
    const result = await run(api.security.disable(passphrase), t('error.op.encryptionDisable'));
    setSecurityBusy(false);
    if (!result) {
      setSecurityError(t('settings.security.passphraseWrong'));
      return;
    }
    closeSecurityModal();
    await refreshSecurity();
    toast('success', t('settings.security.disabledToast'));
  };

  const exportRecovery = async () => {
    if (!api) return;
    const confirmed = await confirm({
      title: t('settings.security.exportTitle'),
      message: t('settings.security.exportBody'),
      confirmLabel: t('settings.security.exportConfirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!confirmed) return;
    setExportingRecovery(true);
    try {
      const result = await securityExportRecovery(api);
      // `null` means the user cancelled the native Save dialog: no toast.
      if (!result) return;
      await refreshSecurity();
      toast(
        'success',
        t('settings.security.exportedTitle'),
        t('settings.security.exportedPath', { path: result.path }),
      );
      if (result.replacedOldFile) {
        toast(
          'warning',
          t('settings.security.recoveryOldFileTitle'),
          t('settings.security.recoveryOldFileBody', { path: result.path }),
        );
      }
    } catch (error) {
      toast('error', t('error.op.exportRecovery'), errorMessage(error));
    } finally {
      setExportingRecovery(false);
    }
  };

  const clearLogsAndHistory = async () => {
    if (!api) return;
    const confirmed = await confirm({
      title: t('settings.security.clearLogsConfirmTitle'),
      message: t('settings.security.clearLogsConfirmBody'),
      confirmLabel: t('settings.security.clearLogsConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    setClearingLogs(true);
    try {
      await logsClearAll(api);
      await refreshLogs();
      toast('success', t('settings.security.clearLogsToast'));
    } catch (error) {
      toast('error', t('error.op.logsClearAll'), errorMessage(error));
    } finally {
      setClearingLogs(false);
    }
  };

  const openUnlockPrompt = () => {
    window.dispatchEvent(new Event(UNLOCK_PROMPT_EVENT));
  };

  const saveCredentials = async () => {
    if (!api) return;
    const idValue = Number.parseInt(apiId, 10);
    if (!Number.isFinite(idValue) || idValue <= 0 || !/^[a-f0-9]{32}$/i.test(apiHash.trim())) {
      setCredentialError(t('settings.advanced.credentialsInvalid'));
      return;
    }
    setCredentialError(null);
    setSavingCredentials(true);
    const result = await run(api.credentials.set(idValue, apiHash.trim()), t('error.op.credentials'));
    setSavingCredentials(false);
    if (!result) return;
    setApiHash('');
    await refreshCredentials();
    toast('success', t('settings.advanced.credentialsSaved'));
  };

  const clearCredentials = async () => {
    if (!api) return;
    const result = await run(api.credentials.clear(), t('error.op.credentialsClear'));
    if (!result) return;
    await refreshCredentials();
    toast('success', t('settings.advanced.credentialsCleared'));
  };

  const resetAll = async () => {
    const confirmed = await confirm({
      title: t('settings.advanced.resetConfirmTitle'),
      message: t('settings.advanced.resetConfirmBody'),
      confirmLabel: t('settings.advanced.resetConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    await resetSettings();
  };

  const logoutAccount = async () => {
    if (!api) return;
    const confirmed = await confirm({
      title: t('settings.account.logoutConfirmTitle'),
      message: t('settings.account.logoutConfirmBody'),
      confirmLabel: t('settings.account.logoutConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    await run(api.auth.logout(), t('error.op.logout'));
  };

  const quitApp = async () => {
    if (!api) return;
    const confirmed = await confirm({
      title: t('settings.dangerQuitConfirmTitle'),
      message: t('settings.dangerQuitConfirmBody'),
      confirmLabel: t('settings.dangerQuitConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    await run(api.app.quit(), t('error.op.quit'));
  };

  const manageChannels = () => {
    window.location.hash = '#/sync';
  };

  const commitChannelTitle = () => {
    const trimmed = channelTitle.trim();
    if (trimmed && trimmed !== settings.channelTitle) update({ channelTitle: trimmed });
    else setChannelTitle(settings.channelTitle);
  };

  const commitDeviceName = () => {
    if (deviceName !== settings.deviceName) update({ deviceName });
  };

  const cacheOptions = CACHE_PRESETS.includes(settings.cacheMaxBytes)
    ? CACHE_PRESETS
    : [...CACHE_PRESETS, settings.cacheMaxBytes].sort((a, b) => a - b);
  const stagingOptions = STAGING_PRESETS.includes(settings.stagingMaxBytes)
    ? STAGING_PRESETS
    : [...STAGING_PRESETS, settings.stagingMaxBytes].sort((a, b) => a - b);
  const warnOptions = WARN_PRESETS.includes(settings.spaceWarnBytes)
    ? WARN_PRESETS
    : [...WARN_PRESETS, settings.spaceWarnBytes].sort((a, b) => a - b);

  const credentialsSourceKey: MessageKey =
    credentials?.source === 'bundled'
      ? 'settings.advanced.apiSourceBundled'
      : credentials?.source === 'custom'
        ? 'settings.advanced.apiSourceCustom'
        : 'settings.advanced.apiSourceNone';

  const renderAccount = () => {
    const account = auth.account;
    const online = auth.phase === 'online';
    return (
      <>
        <SectionCard title={t('settings.account.title')} subtitle={t('settings.account.subtitle')}>
          <dl className="settings-kv">
            <div className="settings-kv__row">
              <dt>{t('settings.account.name')}</dt>
              <dd>
                {account?.displayName ?? t('common.unknown')}
                {account?.username ? ` · @${account.username}` : account?.phoneMasked ? ` · ${account.phoneMasked}` : ''}
              </dd>
            </div>
            <div className="settings-kv__row">
              <dt>{t('settings.account.status')}</dt>
              <dd>
                <Chip tone={online ? 'accent' : 'danger'}>
                  {online ? t('sidebar.connection.online') : t('sidebar.connection.offline')}
                </Chip>
              </dd>
            </div>
            <div className="settings-kv__row">
              <dt>{t('settings.account.device')}</dt>
              <dd>{settings.deviceName}</dd>
            </div>
            <div className="settings-kv__row">
              <dt>{t('settings.account.drive')}</dt>
              <dd>{drive?.mounted && drive.letter ? drive.letter : t('drive.unmounted')}</dd>
            </div>
          </dl>
          <div className="settings-actions">
            <Button variant="danger" icon="logOut" onClick={() => void logoutAccount()}>
              {t('settings.account.logout')}
            </Button>
          </div>
          <p className="settings-note">{t('settings.account.logoutHint')}</p>
          <p className="settings-note">{t('settings.account.quitNote')}</p>
        </SectionCard>
      </>
    );
  };

  const renderGeneral = () => (
    <SectionCard title={t('settings.section.general')}>
      <SettingRow title={t('settings.general.languageTitle')} hint={t('settings.general.languageHint')}>
        <Select
          value={settings.language}
          onChange={(value) => update({ language: value as Settings['language'] })}
          label={t('settings.general.languageTitle')}
          options={[
            { value: 'auto', label: t('settings.general.languageAuto') },
            { value: 'it', label: t('settings.general.languageIt') },
            { value: 'en', label: t('settings.general.languageEn') },
          ]}
        />
      </SettingRow>
      <SettingRow title={t('settings.general.startupTitle')} hint={t('settings.general.startupHint')}>
        <Toggle
          checked={settings.startWithWindows}
          onChange={(checked) => update({ startWithWindows: checked })}
          label={t('settings.general.startupTitle')}
        />
      </SettingRow>
      <SettingRow title={t('settings.general.trayTitle')} hint={t('settings.general.trayHint')}>
        <Toggle
          checked={settings.minimizeToTray}
          onChange={(checked) => update({ minimizeToTray: checked })}
          label={t('settings.general.trayTitle')}
        />
      </SettingRow>
      <SettingRow title={t('settings.general.reduceMotionTitle')} hint={t('settings.general.reduceMotionHint')}>
        <Toggle
          checked={settings.reduceMotion}
          onChange={(checked) => update({ reduceMotion: checked })}
          label={t('settings.general.reduceMotionTitle')}
        />
      </SettingRow>
      <SettingRow title={t('settings.general.deviceNameTitle')} hint={t('settings.general.deviceNameHint')}>
        <TextField
          value={deviceName}
          onChange={(event) => setDeviceName(event.target.value.slice(0, 48))}
          onBlur={commitDeviceName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          placeholder={t('settings.general.deviceNamePlaceholder')}
          aria-label={t('settings.general.deviceNameTitle')}
          className="field--inline"
        />
      </SettingRow>
    </SectionCard>
  );

  const renderDrive = () => (
    <>
      <SectionCard title={t('settings.section.drive')}>
        <SettingRow title={t('settings.drive.letterTitle')} hint={t('settings.drive.letterHint')}>
          <Select
            value={settings.driveLetter}
            onChange={(value) => update({ driveLetter: value })}
            label={t('settings.drive.letterTitle')}
            options={DRIVE_LETTERS.map((letter) => ({ value: letter, label: `${letter}:` }))}
          />
        </SettingRow>
        <SettingRow title={t('settings.drive.autoMountTitle')} hint={t('settings.drive.autoMountHint')}>
          <Toggle
            checked={settings.autoMount}
            onChange={(checked) => update({ autoMount: checked })}
            label={t('settings.drive.autoMountTitle')}
          />
        </SettingRow>
        <SettingRow title={t('settings.drive.channelTitleTitle')} hint={t('settings.drive.channelTitleHint')}>
          <TextField
            value={channelTitle}
            onChange={(event) => setChannelTitle(event.target.value.slice(0, 64))}
            onBlur={commitChannelTitle}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitChannelTitle();
            }}
            placeholder={t('settings.drive.channelTitlePlaceholder')}
            aria-label={t('settings.drive.channelTitleTitle')}
            className="field--inline"
          />
        </SettingRow>
        <SettingRow title={t('settings.drive.topLevelTitle')} hint={t('settings.drive.topLevelHint')}>
          <Toggle
            checked={settings.topLevelChannelsEnabled}
            onChange={(checked) => update({ topLevelChannelsEnabled: checked })}
            label={t('settings.drive.topLevelTitle')}
          />
        </SettingRow>
        <SettingRow title={t('settings.drive.capacityTitle')} hint={t('settings.drive.capacityHint')}>
          <Chip tone="accent">{`∞ ${t('space.unlimited')}`}</Chip>
        </SettingRow>
      </SectionCard>

      <SectionCard title={t('settings.drive.storageTitle')}>
        <SettingRow
          title={t('settings.drive.cacheTitle')}
          hint={t('settings.drive.cacheHintValue', { size: formatBytes(settings.cacheMaxBytes, lang) })}
        >
          <Select
            value={String(settings.cacheMaxBytes)}
            onChange={(value) => update({ cacheMaxBytes: Number(value) })}
            label={t('settings.drive.cacheTitle')}
            options={cacheOptions.map((bytes) => ({ value: String(bytes), label: formatBytes(bytes, lang) }))}
          />
        </SettingRow>
        <SettingRow
          title={t('settings.drive.stagingTitle')}
          hint={t('settings.drive.stagingHintValue', { size: formatBytes(settings.stagingMaxBytes, lang) })}
        >
          <Select
            value={String(settings.stagingMaxBytes)}
            onChange={(value) => update({ stagingMaxBytes: Number(value) })}
            label={t('settings.drive.stagingTitle')}
            options={stagingOptions.map((bytes) => ({ value: String(bytes), label: formatBytes(bytes, lang) }))}
          />
        </SettingRow>
        <p className="settings-note">{t('settings.drive.cacheHint')}</p>
        <p className="settings-note">{t('settings.drive.stagingHint')}</p>
      </SectionCard>
    </>
  );

  const renderPerformance = () => (
    <>
      <SectionCard title={t('settings.section.performance')}>
        <SettingRow title={t('settings.performance.uploadTitle')} hint={t('settings.performance.uploadHint')}>
          <Stepper
            value={settings.uploadConcurrency}
            min={1}
            max={2}
            onChange={(value) => update({ uploadConcurrency: value })}
            label={t('settings.performance.uploadTitle')}
          />
        </SettingRow>
        <SettingRow title={t('settings.performance.downloadTitle')} hint={t('settings.performance.downloadHint')}>
          <Stepper
            value={settings.downloadConcurrency}
            min={1}
            max={4}
            onChange={(value) => update({ downloadConcurrency: value })}
            label={t('settings.performance.downloadTitle')}
          />
        </SettingRow>
        <SettingRow title={t('settings.performance.speedTitle')} hint={t('settings.performance.speedHint')}>
          <Select
            value={String(settings.speedLimitKBps)}
            onChange={(value) => update({ speedLimitKBps: Number(value) })}
            label={t('settings.performance.speedTitle')}
            options={SPEED_PRESETS.map((kib) => ({
              value: String(kib),
              label: kib === 0 ? t('settings.performance.speedUnlimited') : formatSpeed(kib * 1024, lang),
            }))}
          />
        </SettingRow>
      </SectionCard>

      <SectionCard
        title={t('settings.performance.spaceWarnTitle')}
        subtitle={t('settings.performance.spaceWarnHint')}
        actions={
          <Select
            value={String(settings.spaceWarnBytes)}
            onChange={(value) => update({ spaceWarnBytes: Number(value) })}
            label={t('settings.performance.spaceWarnTitle')}
            options={warnOptions.map((bytes) => ({ value: String(bytes), label: formatBytes(bytes, lang) }))}
          />
        }
      />
    </>
  );

  const renderSecurity = () => (
    <>
    <SectionCard>
      <div className={cx('encryption-status', encryptionOn ? 'is-on' : 'is-off')}>
        <span className="encryption-status__icon">
          <Icon name={encryptionOn ? 'lock' : 'unlock'} size={22} />
        </span>
        <div className="encryption-status__text">
          <p className="encryption-status__title">{t('settings.security.statusTitle')}</p>
          <p className="encryption-status__hint">
            {encryptionOn ? t('settings.security.onHint') : t('settings.security.offHint')}
          </p>
        </div>
        <Chip tone={encryptionOn ? 'ok' : 'warn'}>
          {encryptionOn ? t('settings.security.on') : t('settings.security.off')}
        </Chip>
      </div>

      <dl className="settings-kv">
        <div className="settings-kv__row">
          <dt>{t('settings.security.fingerprint')}</dt>
          <dd className="mono">{security?.keyFingerprint ?? t('common.notAvailable')}</dd>
        </div>
        <div className="settings-kv__row">
          <dt>{t('settings.security.passphraseSet')}</dt>
          <dd>{security?.passphraseSet ? t('common.yes') : t('common.no')}</dd>
        </div>
        <div className="settings-kv__row">
          <dt>{t('settings.security.recoveryExported')}</dt>
          <dd>
            {security?.recoveryExported
              ? t('settings.security.recoveryExported')
              : t('settings.security.recoveryNotExported')}
          </dd>
        </div>
        {security?.encryptionEnabled ? (
          <div className="settings-kv__row">
            <dt>{t('settings.security.vaultStatus')}</dt>
            <dd>
              <Chip tone={security?.locked ? 'warn' : 'ok'}>
                {security?.locked
                  ? t('settings.security.vaultLocked')
                  : t('settings.security.vaultUnlocked')}
              </Chip>
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="security-notes">
        <div className="security-note">
          <span className="security-note__icon is-positive">
            <Icon name="shieldCheck" size={16} />
          </span>
          <div>
            <p className="security-note__title">{t('settings.security.advantageTitle')}</p>
            <p className="security-note__body">{t('settings.security.advantageBody')}</p>
          </div>
        </div>
        <div className="security-note">
          <span className="security-note__icon is-negative">
            <Icon name="alertTriangle" size={16} />
          </span>
          <div>
            <p className="security-note__title">{t('settings.security.riskTitle')}</p>
            <p className="security-note__body">{t('settings.security.riskBody')}</p>
          </div>
        </div>
        <div className="security-note">
          <span className="security-note__icon">
            <Icon name="eye" size={16} />
          </span>
          <div>
            <p className="security-note__title">{t('settings.security.visibilityTitle')}</p>
            <p className="security-note__body">{t('settings.security.visibilityBody')}</p>
          </div>
        </div>
      </div>

      <div className="settings-actions">
        {security?.locked ? (
          <Button variant="primary" icon="unlock" onClick={openUnlockPrompt}>
            {t('settings.security.unlockAction')}
          </Button>
        ) : null}
        {encryptionOn ? (
          <>
            <Button
              variant="secondary"
              icon="download"
              loading={exportingRecovery}
              onClick={() => void exportRecovery()}
            >
              {t('settings.security.exportRecovery')}
            </Button>
            <Button variant="danger" icon="unlock" onClick={() => setEncryptModal('disable')}>
              {t('settings.security.disable')}
            </Button>
          </>
        ) : (
          <Button variant="primary" icon="lock" onClick={() => setEncryptModal('enable')}>
            {t('settings.security.enable')}
          </Button>
        )}
      </div>
      {encryptionOn ? (
        <p className="settings-note">{t('settings.security.exportHint')}</p>
      ) : null}
    </SectionCard>

    <SectionCard
      title={t('settings.security.clearLogsTitle')}
      subtitle={t('settings.security.clearLogsHint')}
    >
      <div className="settings-actions">
        <Button
          variant="danger"
          icon="trash"
          loading={clearingLogs}
          onClick={() => void clearLogsAndHistory()}
        >
          {t('settings.security.clearLogs')}
        </Button>
      </div>
    </SectionCard>
    </>
  );

  const renderSync = () => (
    <SectionCard title={t('settings.section.sync')}>
      <SettingRow title={t('settings.sync.enabledTitle')} hint={t('settings.sync.enabledHint')}>
        <Toggle
          checked={settings.syncEnabled}
          onChange={(checked) => update({ syncEnabled: checked })}
          label={t('settings.sync.enabledTitle')}
        />
      </SettingRow>
      <dl className="settings-kv">
        <div className="settings-kv__row">
          <dt>{t('settings.sync.channelsTitle')}</dt>
          <dd>{formatNumber(settings.syncChannelIds.length, lang)}</dd>
        </div>
        <div className="settings-kv__row">
          <dt>{t('settings.sync.indexed')}</dt>
          <dd>{formatNumber(sync?.indexedMessages ?? 0, lang)}</dd>
        </div>
        <div className="settings-kv__row">
          <dt>{t('settings.sync.lastScan')}</dt>
          <dd>{sync?.lastScanAt ? formatDateTime(sync.lastScanAt, lang) : t('sync.neverScanned')}</dd>
        </div>
      </dl>
      <div className="settings-actions">
        <Button variant="secondary" icon="sync" onClick={manageChannels}>
          {t('settings.sync.openChannels')}
        </Button>
      </div>
      <p className="settings-note">{t('settings.sync.channelsHint')}</p>
    </SectionCard>
  );

  const renderAdvanced = () => (
    <>
      <SectionCard title={t('settings.advanced.credentialsTitle')} subtitle={t('settings.advanced.credentialsHint')}>
        <div className="credentials-status">
          <span className="credentials-status__icon">
            <Icon name="key" size={18} />
          </span>
          <div className="credentials-status__text">
            <span className="credentials-status__title">
              {credentials?.configured
                ? t('settings.advanced.credentialsCustom')
                : t('settings.advanced.credentialsNone')}
            </span>
            <span className="credentials-status__meta">
              {t('settings.advanced.apiSource')}: {t(credentialsSourceKey)}
              {credentials?.apiIdMasked ? ` · ${t('settings.advanced.apiIdMasked', { id: credentials.apiIdMasked })}` : ''}
            </span>
          </div>
          <Chip tone={credentials?.configured ? 'ok' : 'muted'}>{t(credentialsSourceKey)}</Chip>
        </div>

        <div className="settings-form-grid">
          <TextField
            label={t('settings.advanced.apiId')}
            value={apiId}
            onChange={(event) => {
              setApiId(event.target.value.replace(/[^\d]/g, '').slice(0, 12));
              setCredentialError(null);
            }}
            inputMode="numeric"
            placeholder={t('settings.advanced.apiIdPlaceholder')}
            error={credentialError}
          />
          <TextField
            label={t('settings.advanced.apiHash')}
            value={apiHash}
            onChange={(event) => {
              setApiHash(event.target.value.trim().slice(0, 40));
              setCredentialError(null);
            }}
            placeholder={t('settings.advanced.apiHashPlaceholder')}
            className="mono-input"
          />
        </div>

        <div className="settings-actions">
          <Button variant="primary" icon="check" onClick={() => void saveCredentials()} loading={savingCredentials}>
            {t('settings.advanced.saveCredentials')}
          </Button>
          <Button
            variant="ghost"
            icon="trash"
            onClick={() => void clearCredentials()}
            disabled={!credentials?.configured}
          >
            {t('settings.advanced.clearCredentials')}
          </Button>
          {api ? (
            <Button
              variant="ghost"
              icon="externalLink"
              onClick={() => void run(api.app.openExternal('telegramApi'), t('error.op.openExternal'))}
            >
              {t('settings.advanced.getApiId')}
            </Button>
          ) : null}
        </div>
        <p className="settings-note">{t('settings.advanced.customCredentialsHint')}</p>
      </SectionCard>

      <SectionCard title={t('settings.advanced.foldersTitle')} subtitle={t('settings.advanced.foldersHint')}>
        <div className="settings-actions">
          <Button
            variant="secondary"
            icon="folderOpen"
            onClick={() => api && void run(api.app.openDataDir(), t('settings.openFolderError'))}
          >
            {t('settings.advanced.openDataDir')}
          </Button>
          <Button
            variant="secondary"
            icon="logs"
            onClick={() => api && void run(api.app.openLogDir(), t('settings.openFolderError'))}
          >
            {t('settings.advanced.openLogDir')}
          </Button>
        </div>
        <dl className="settings-kv">
          <div className="settings-kv__row">
            <dt>{t('settings.advanced.version')}</dt>
            <dd>{info?.appVersion ?? t('common.notAvailable')}</dd>
          </div>
          <div className="settings-kv__row">
            <dt>{t('settings.advanced.dataDir')}</dt>
            <dd className="mono settings-kv__path">{info?.dataDir ?? t('common.notAvailable')}</dd>
          </div>
          <div className="settings-kv__row">
            <dt>{t('settings.advanced.logsDir')}</dt>
            <dd className="mono settings-kv__path">{info?.logsDir ?? t('common.notAvailable')}</dd>
          </div>
        </dl>
      </SectionCard>

      <SectionCard title={t('settings.advanced.resetTitle')} subtitle={t('settings.advanced.resetHint')}>
        <div className="settings-actions">
          <Button variant="danger" icon="refresh" onClick={() => void resetAll()}>
            {t('settings.advanced.resetAction')}
          </Button>
        </div>
      </SectionCard>

      <SectionCard
        title={t('settings.dangerTitle')}
        subtitle={t('settings.dangerHint')}
        className="danger-zone"
      >
        <div className="settings-actions">
          <Button variant="danger" icon="logOut" onClick={() => void quitApp()}>
            {t('settings.dangerQuit')}
          </Button>
        </div>
        <p className="settings-note">{t('settings.dangerQuitHint')}</p>
      </SectionCard>
    </>
  );

  const renderSection = () => {
    switch (section) {
      case 'account':
        return renderAccount();
      case 'drive':
        return renderDrive();
      case 'performance':
        return renderPerformance();
      case 'security':
        return renderSecurity();
      case 'sync':
        return renderSync();
      case 'advanced':
        return renderAdvanced();
      default:
        return renderGeneral();
    }
  };

  return (
    <div className="page page--scroll">
      <div className="page__scroll">
        <PageHeader
          title={t('settings.title')}
          subtitle={t('settings.subtitle')}
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon="refresh"
              onClick={() => {
                void refreshSecurity();
                void refreshCredentials();
              }}
            >
              {t('common.refresh')}
            </Button>
          }
        />

        <div className="settings-layout">
          <nav className="settings-nav" aria-label={t('settings.sectionNavAria')}>
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cx('settings-nav__item', section === item.id && 'is-active')}
                aria-current={section === item.id ? 'true' : undefined}
                onClick={() => setSection(item.id)}
              >
                <span className="settings-nav__indicator" aria-hidden="true" />
                <Icon name={item.icon} size={17} />
                <span>{t(item.label)}</span>
              </button>
            ))}
          </nav>
          <div className="settings-content">
            {renderSection()}
          </div>
        </div>
      </div>

      <Modal
        open={encryptModal === 'enable'}
        title={t('settings.security.enableTitle')}
        description={t('settings.security.enableBody')}
        onClose={closeSecurityModal}
        width={520}
        footer={
          <>
            <Button onClick={closeSecurityModal}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              icon="lock"
              loading={securityBusy}
              onClick={() => void submitEnable()}
              disabled={passphrase.length < 8 || passphrase !== passphraseConfirm}
            >
              {t('settings.security.confirmEnable')}
            </Button>
          </>
        }
      >
        <div className="security-form">
          <TextField
            label={t('settings.security.passphrase')}
            type="password"
            value={passphrase}
            onChange={(event) => {
              setPassphrase(event.target.value);
              setSecurityError(null);
            }}
            placeholder={t('settings.security.passphrasePlaceholder')}
            autoFocus
            autoComplete="new-password"
          />
          <TextField
            label={t('settings.security.passphraseConfirm')}
            type="password"
            value={passphraseConfirm}
            onChange={(event) => {
              setPassphraseConfirm(event.target.value);
              setSecurityError(null);
            }}
            placeholder={t('settings.security.passphraseConfirmPlaceholder')}
            autoComplete="new-password"
            error={securityError}
          />
          <StrengthMeter value={strength} />
          <div className="security-warning">
            <p className="security-warning__title">
              <Icon name="alertTriangle" size={15} />
              {t('settings.security.riskTitle')}
            </p>
            <p className="security-warning__body">{t('settings.security.riskBody')}</p>
          </div>
          <p className="settings-note">{t('settings.security.visibilityBody')}</p>
        </div>
      </Modal>

      <Modal
        open={encryptModal === 'disable'}
        title={t('settings.security.confirmDisableTitle')}
        description={t('settings.security.confirmDisableBody')}
        onClose={closeSecurityModal}
        width={460}
        tone="danger"
        footer={
          <>
            <Button onClick={closeSecurityModal}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              icon="unlock"
              loading={securityBusy}
              onClick={() => void submitDisable()}
            >
              {t('settings.security.confirmDisableAction')}
            </Button>
          </>
        }
      >
        <div className="security-form">
          <TextField
            label={t('settings.security.passphrase')}
            type="password"
            value={passphrase}
            onChange={(event) => {
              setPassphrase(event.target.value);
              setSecurityError(null);
            }}
            placeholder={t('settings.security.passphrasePlaceholder')}
            autoFocus
            autoComplete="current-password"
            error={securityError}
          />
          <div className="security-warning">
            <p className="security-warning__title">
              <Icon name="alertTriangle" size={15} />
              {t('settings.security.riskTitle')}
            </p>
            <p className="security-warning__body">{t('settings.security.riskBody')}</p>
          </div>
        </div>
      </Modal>
    </div>
  );
}
