// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Authentication gate: branded full-window composition with QR and phone
 * sign-in flows, 2FA password, error banners and the API-key notice.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useApp } from '../state/AppState';
import { errorTextForCode } from '../lib/errors';
import type { MessageKey } from '../i18n';
import { useNow } from '../lib/hooks';
import { Icon, SideraleMark } from '../lib/icons';
import { Button, Segmented, Spinner, TextField, cx } from '../components/ui';
import { Modal } from '../components/Modal';

const QR_TOTAL_SECONDS = 30;
const QR_CIRCUMFERENCE = 2 * Math.PI * 56;

/** Deterministic starfield (no randomness between renders). */
const STARS = Array.from({ length: 120 }, (_, index) => ({
  x: (index * 173 + 41) % 1440,
  y: (index * 97 + 29) % 900,
  r: index % 11 === 0 ? 1.5 : index % 5 === 0 ? 1 : 0.65,
  o: 0.16 + ((index * 17) % 55) / 100,
}));

type Pending = 'qr' | 'phone' | 'code' | 'password' | 'cancel' | null;

function AuthErrorBanner({ message }: { message: string }) {
  const { t } = useApp();
  return (
    <div className="auth-error" role="alert">
      <span className="auth-error__icon">
        <Icon name="alertCircle" size={17} />
      </span>
      <div className="auth-error__text">
        <p className="auth-error__title">{t('login.errorTitle')}</p>
        <p className="auth-error__message">{message}</p>
      </div>
    </div>
  );
}

function OrbitArt() {
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ring = `login-ring-${id}`;
  const core = `login-core-${id}`;
  return (
    <svg className="login__orbit-art" viewBox="0 0 260 260" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={ring} x1="0" y1="0" x2="260" y2="260" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#B8ECFF" stopOpacity="0.9" />
          <stop offset="0.6" stopColor="#7FD3FF" stopOpacity="0.35" />
          <stop offset="1" stopColor="#3E8FE0" stopOpacity="0.05" />
        </linearGradient>
        <radialGradient id={core} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#EAF9FF" stopOpacity="0.95" />
          <stop offset="0.35" stopColor="#7FD3FF" stopOpacity="0.5" />
          <stop offset="1" stopColor="#0B1220" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="130" cy="130" r="122" fill="none" stroke={`url(#${ring})`} strokeWidth="0.8" />
      <circle cx="130" cy="130" r="96" fill="none" stroke={`url(#${ring})`} strokeWidth="1.1" strokeDasharray="2 7" />
      <ellipse
        cx="130"
        cy="130"
        rx="118"
        ry="46"
        fill="none"
        stroke={`url(#${ring})`}
        strokeWidth="1.2"
        transform="rotate(-22 130 130)"
      />
      <circle cx="130" cy="130" r="70" fill={`url(#${core})`} opacity="0.55" />
      <path
        d="M130 60 136.5 123.5 200 130 136.5 136.5 130 200 123.5 136.5 60 130 123.5 123.5Z"
        fill={`url(#${ring})`}
        opacity="0.9"
      />
      <circle cx="130" cy="130" r="4.5" fill="#F4FCFF" />
      <circle cx="36" cy="74" r="2.2" fill="#B8ECFF" opacity="0.8" />
      <circle cx="222" cy="188" r="1.8" fill="#7FD3FF" opacity="0.7" />
    </svg>
  );
}

export function Login() {
  const { t, lang, info, auth, credentials, refreshCredentials, updateSettings, run, api } = useApp();
  const [tab, setTab] = useState<'qr' | 'phone'>('qr');
  const [pending, setPending] = useState<Pending>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<MessageKey | null>(null);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [apiIdInput, setApiIdInput] = useState('');
  const [apiHashInput, setApiHashInput] = useState('');
  const [showApiHash, setShowApiHash] = useState(false);
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [credentialsSaved, setCredentialsSaved] = useState(false);
  const now = useNow(500);
  const qrAutoStarted = useRef(false);

  const phase = auth.phase;
  const effectiveTab: 'qr' | 'phone' = phase === 'phone' || phase === 'code' || phase === 'password' ? 'phone' : tab;
  const credentialsMissing = credentials !== null && !credentials.configured;

  // Ask for a fresh QR code when the backend starts logged out. Without API
  // credentials a QR code cannot work, so wait until they are configured.
  useEffect(() => {
    if (!api) return;
    if (credentialsMissing) {
      qrAutoStarted.current = false;
      return;
    }
    if (phase === 'logged_out' && !auth.qrDataUrl && !qrAutoStarted.current) {
      qrAutoStarted.current = true;
      void api.auth.startQr().catch(() => undefined);
    }
    if (phase === 'qr' && auth.qrDataUrl) qrAutoStarted.current = false;
  }, [api, auth.qrDataUrl, phase, credentialsMissing]);

  const handle = useCallback(
    async (kind: Pending, operation: () => Promise<unknown>) => {
      setPending(kind);
      setLocalError(null);
      try {
        await run(operation(), t('login.errorTitle'));
      } finally {
        setPending(null);
      }
    },
    [run],
  );

  const refreshQr = () => {
    if (!api) return;
    void handle('qr', () => api.auth.startQr());
  };

  const openCredentials = () => {
    setCredentialError(null);
    setCredentialsSaved(false);
    setCredentialsOpen(true);
  };

  const closeCredentials = () => {
    setCredentialsOpen(false);
    setCredentialError(null);
  };

  const submitCredentials = async () => {
    if (!api) return;
    const idValue = Number.parseInt(apiIdInput, 10);
    const hash = apiHashInput.trim();
    if (!Number.isFinite(idValue) || idValue <= 0 || !/^[a-f0-9]{32}$/i.test(hash)) {
      setCredentialError(t('settings.advanced.credentialsInvalid'));
      return;
    }
    setCredentialError(null);
    setCredentialBusy(true);
    try {
      const result = await run(api.credentials.set(idValue, hash), t('error.op.credentials'));
      if (!result) return;
      setCredentialsSaved(true);
      await refreshCredentials();
    } finally {
      setCredentialBusy(false);
    }
  };

  const retryQrAfterCredentials = () => {
    closeCredentials();
    setTab('qr');
    setLocalError(null);
    refreshQr();
  };

  const submitPhone = (event: FormEvent) => {
    event.preventDefault();
    if (!api) return;
    if (phone.replace(/\D/g, '').length < 7) {
      setLocalError('error.E_PHONE_INVALID');
      return;
    }
    void handle('phone', () => api.auth.phone(phone));
  };

  const submitCode = (event: FormEvent) => {
    event.preventDefault();
    if (!api) return;
    if (code.replace(/\D/g, '').length < 5) {
      setLocalError('error.E_CODE_INVALID');
      return;
    }
    void handle('code', () => api.auth.code(code));
  };

  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    if (!api) return;
    if (password.length < 3) {
      setLocalError('error.E_PASSWORD_INVALID');
      return;
    }
    void handle('password', () => api.auth.password(password));
  };

  const backToQr = async () => {
    if (!api) return;
    setTab('qr');
    setCode('');
    setPassword('');
    setLocalError(null);
    await handle('cancel', async () => {
      await api.auth.cancel();
      await api.auth.startQr();
    });
  };

  const cancelSignIn = async () => {
    if (!api) return;
    setTab('qr');
    setCode('');
    setPassword('');
    setLocalError(null);
    await handle('cancel', async () => {
      await api.auth.cancel();
      await api.auth.startQr();
    });
  };

  const changeTab = (next: string) => {
    if (next === 'qr') {
      if (phase === 'code' || phase === 'password' || phase === 'phone') {
        void backToQr();
      } else {
        setTab('qr');
        setLocalError(null);
      }
      return;
    }
    setTab('phone');
    setLocalError(null);
  };

  const remaining =
    auth.qrExpiresAt !== null ? Math.max(0, Math.ceil((auth.qrExpiresAt - now) / 1000)) : 0;
  const ringOffset = QR_CIRCUMFERENCE * (1 - Math.min(1, remaining / QR_TOTAL_SECONDS));
  const errorMessage = localError
    ? t(localError)
    : auth.errorCode
      ? errorTextForCode(lang, auth.errorCode)
      : null;

  const renderPhoneFlow = () => {
    if (phase === 'code') {
      return (
        <form className="auth-form" onSubmit={submitCode}>
          <p className="auth-form__lead">{t('login.codeSubtitle', { phone: auth.phoneMasked ?? '' })}</p>
          <TextField
            label={t('login.codeLabel')}
            value={code}
            onChange={(event) => {
              setCode(event.target.value.replace(/[^\d]/g, '').slice(0, 6));
              setLocalError(null);
            }}
            placeholder={t('login.codePlaceholder')}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            className="field--code"
            icon="key"
          />
          <Button
            type="submit"
            variant="primary"
            block
            loading={pending === 'code'}
            icon="check"
          >
            {pending === 'code' ? t('login.codeVerifying') : t('login.codeSubmit')}
          </Button>
          <div className="auth-form__links">
            <Button variant="ghost" size="sm" icon="arrowLeft" onClick={() => void backToQr()}>
              {t('login.back')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void cancelSignIn()} loading={pending === 'cancel'}>
              {t('login.cancel')}
            </Button>
          </div>
        </form>
      );
    }

    if (phase === 'password') {
      return (
        <form className="auth-form" onSubmit={submitPassword}>
          <p className="auth-form__lead">{t('login.passwordSubtitle')}</p>
          <TextField
            label={t('login.passwordLabel')}
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setLocalError(null);
            }}
            placeholder={t('login.passwordPlaceholder')}
            autoComplete="current-password"
            autoFocus
            icon="lock"
            trailing={
              <button
                type="button"
                className="input-action"
                aria-label={showPassword ? t('login.passwordHide') : t('login.passwordShow')}
                title={showPassword ? t('login.passwordHide') : t('login.passwordShow')}
                onClick={() => setShowPassword((current) => !current)}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
              </button>
            }
          />
          <Button
            type="submit"
            variant="primary"
            block
            loading={pending === 'password'}
            icon="logOut"
          >
            {pending === 'password' ? t('login.passwordVerifying') : t('login.passwordSubmit')}
          </Button>
          <div className="auth-form__links">
            <Button variant="ghost" size="sm" icon="arrowLeft" onClick={() => void backToQr()}>
              {t('login.back')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void cancelSignIn()} loading={pending === 'cancel'}>
              {t('login.cancel')}
            </Button>
          </div>
        </form>
      );
    }

    return (
      <form className="auth-form" onSubmit={submitPhone}>
        <p className="auth-form__lead">{t('login.phoneSubtitle')}</p>
        <TextField
          label={t('login.phoneLabel')}
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value.slice(0, 24));
            setLocalError(null);
          }}
          placeholder={t('login.phonePlaceholder')}
          hint={t('login.phoneHint')}
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          icon="phone"
        />
        <Button type="submit" variant="primary" block loading={pending === 'phone'} icon="phone">
          {pending === 'phone' ? t('login.phoneSending') : t('login.phoneSubmit')}
        </Button>
        <div className="auth-form__links">
          <Button variant="ghost" size="sm" icon="qr" onClick={() => changeTab('qr')}>
            {t('login.backToQr')}
          </Button>
        </div>
      </form>
    );
  };

  const renderQrActive = () => (
    <div className="qr-panel">
      <div className="qr-frame">
        <div className="qr-image-wrap">
          {auth.qrDataUrl ? (
            <img
              className="qr-image"
              src={auth.qrDataUrl}
              alt={t('login.scanQrAria')}
              width={186}
              height={186}
              draggable={false}
            />
          ) : (
            <div className="qr-loading">
              <Spinner size={30} label={t('login.qrLoading')} />
              <span>{t('login.qrLoading')}</span>
            </div>
          )}
        </div>
        <svg className="qr-ring" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
          <circle className="qr-ring__track" cx="60" cy="60" r="56" />
          <circle
            className={cx('qr-ring__progress', remaining <= 5 && 'is-warn')}
            cx="60"
            cy="60"
            r="56"
            strokeDasharray={QR_CIRCUMFERENCE}
            strokeDashoffset={ringOffset}
          />
        </svg>
      </div>
      <p className="qr-title">{t('login.qrTitle')}</p>
      <p className="qr-hint">{t('login.qrHint')}</p>
      <div className="qr-meta">
        <span
          className={cx('qr-countdown', remaining <= 5 && 'is-warn')}
          aria-label={t('login.countdownAria', { seconds: remaining })}
        >
          <Icon name="clock" size={14} />
          {remaining > 0 ? t('login.qrCountdown', { seconds: remaining }) : t('login.qrExpired')}
        </span>
        <Button
          variant="ghost"
          size="sm"
          icon="refresh"
          onClick={refreshQr}
          loading={pending === 'qr'}
        >
          {t('login.qrRefresh')}
        </Button>
      </div>
      <div className="login-divider">
        <span>{t('common.or')}</span>
      </div>
      <Button variant="secondary" block icon="phone" onClick={() => changeTab('phone')}>
        {t('login.orPhone')}
      </Button>
    </div>
  );

  const renderQrUnavailable = () => (
    <div className="qr-panel">
      <div className="qr-unavailable">
        <span className="qr-unavailable__icon">
          <Icon name="key" size={26} />
        </span>
        <p className="qr-unavailable__title">{t('login.qrUnavailableTitle')}</p>
        <p className="qr-unavailable__body">{t('login.qrUnavailableBody')}</p>
      </div>
      <div className="qr-meta">
        <span className="qr-countdown is-disabled">
          <Icon name="lock" size={14} />
          {t('login.qrUnavailableHint')}
        </span>
        <Button variant="ghost" size="sm" icon="refresh" disabled>
          {t('login.qrRefresh')}
        </Button>
      </div>
      <div className="login-divider">
        <span>{t('common.or')}</span>
      </div>
      <Button variant="secondary" block icon="phone" onClick={() => changeTab('phone')}>
        {t('login.orPhone')}
      </Button>
    </div>
  );

  const renderQr = () => (credentialsMissing ? renderQrUnavailable() : renderQrActive());

  const renderContent = () => {
    if (phase === 'connecting') {
      return (
        <div className="auth-connecting" role="status">
          <Spinner size={34} label={t('login.connecting')} />
          <p className="auth-connecting__title">{t('login.connecting')}</p>
          <p className="auth-connecting__hint">{t('login.connectingHint')}</p>
        </div>
      );
    }
    return effectiveTab === 'qr' ? renderQr() : renderPhoneFlow();
  };

  return (
    <div className="login">
      <div className="drag-strip" aria-hidden="true" />
      <section className="login__visual" aria-label={t('app.name')}>
        <svg
          className="login__stars"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          focusable="false"
        >
          {STARS.map((star, index) => (
            <circle
              key={index}
              cx={star.x}
              cy={star.y}
              r={star.r}
              fill="#B8ECFF"
              opacity={star.o}
            />
          ))}
        </svg>
        <div className="login__glow login__glow--a" aria-hidden="true" />
        <div className="login__glow login__glow--b" aria-hidden="true" />
        <div className="login__orbit" aria-hidden="true">
          <OrbitArt />
        </div>

        <div className="login__brand">
          <SideraleMark size={36} />
          <div className="login__brand-text">
            <span className="login__brand-name">{t('app.name')}</span>
            <span className="login__brand-tag">{t('app.tagline')}</span>
          </div>
        </div>

        <div className="login__pitch">
          <p className="login__eyebrow">
            <span className="login__eyebrow-dot" aria-hidden="true" />
            {t('app.independent')}
          </p>
          <h1 className="login__title">{t('login.visualTitle')}</h1>
          <p className="login__subtitle">{t('login.visualSubtitle')}</p>
          <ul className="login__bullets">
            {(['login.visualBullet1', 'login.visualBullet2', 'login.visualBullet3'] as const).map(
              (key) => (
                <li key={key} className="login__bullet">
                  <span className="login__bullet-icon">
                    <Icon name="check" size={12} strokeWidth={2.4} />
                  </span>
                  {t(key)}
                </li>
              ),
            )}
          </ul>
        </div>

        <div className="login__visual-foot">
          <p className="login__responsible">
            <Icon name="info" size={15} />
            <span>{t('login.responsible')}</span>
          </p>
          <div className="login__foot-meta">
            <span>{t('login.footerVersion', { version: info?.appVersion ?? '1.0.0' })}</span>
            <span className="login__foot-dot" aria-hidden="true" />
            <span>{t('login.footerTelemetry')}</span>
          </div>
        </div>
      </section>

      <section className="login__auth" aria-label={t('login.cardTitle')}>
        <div className="login-card">
          <header className="login-card__head">
            <h2 className="login-card__title">{t('login.cardTitle')}</h2>
            <p className="login-card__subtitle">{t('login.cardSubtitle')}</p>
          </header>

          <Segmented
            items={[
              { id: 'qr', label: t('login.tabQr'), icon: 'qr' },
              { id: 'phone', label: t('login.tabPhone'), icon: 'phone' },
            ]}
            active={effectiveTab}
            onChange={changeTab}
            ariaLabel={t('login.tabsAria')}
            className="login-card__tabs"
          />

          {errorMessage ? <AuthErrorBanner message={errorMessage} /> : null}

          <div className="login-card__body">{renderContent()}</div>

          {credentials && !credentials.configured ? (
            <div className="notice notice--warn login-card__notice">
              <span className="notice__icon">
                <Icon name="alertTriangle" size={18} />
              </span>
              <div className="notice__text">
                <p className="notice__title">{t('login.apiKeyNoticeTitle')}</p>
                <p className="notice__body">{t('login.apiKeyNoticeBody')}</p>
                <div className="login-card__notice-actions">
                  <Button variant="primary" size="sm" icon="key" onClick={openCredentials}>
                    {t('login.credentialsAction')}
                  </Button>
                  {api ? (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void run(api.app.openExternal('telegramApi'), t('error.op.openExternal'))}
                    >
                      {t('login.apiKeyNoticeLink')}
                      <Icon name="externalLink" size={13} />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <p className="login__secure">
          <Icon name="lock" size={14} />
          <span>
            {t('login.secure')} · {t('login.secureHint')}
          </span>
        </p>
      </section>

      <div className="login__lang" role="group" aria-label={t('login.languageAria')}>
        {(['it', 'en'] as const).map((code) => (
          <button
            key={code}
            type="button"
            className={cx('login__lang-btn', lang === code && 'is-active')}
            aria-pressed={lang === code}
            onClick={() => void updateSettings({ language: code })}
          >
            {code.toUpperCase()}
          </button>
        ))}
      </div>

      <Modal
        open={credentialsOpen}
        title={t('login.credentialsTitle')}
        description={credentialsSaved ? undefined : t('login.credentialsBody')}
        onClose={closeCredentials}
        width={480}
        footer={
          credentialsSaved ? (
            <>
              <Button onClick={closeCredentials}>{t('common.close')}</Button>
              <Button variant="primary" icon="refresh" onClick={retryQrAfterCredentials}>
                {t('login.credentialsRetryQr')}
              </Button>
            </>
          ) : (
            <>
              <Button onClick={closeCredentials}>{t('common.cancel')}</Button>
              <Button
                variant="primary"
                icon="check"
                loading={credentialBusy}
                onClick={() => void submitCredentials()}
              >
                {t('login.credentialsSave')}
              </Button>
            </>
          )
        }
      >
        {credentialsSaved ? (
          <div className="credentials-success" role="status">
            <span className="credentials-success__icon">
              <Icon name="checkCircle" size={28} />
            </span>
            <p className="credentials-success__title">{t('login.credentialsSaved')}</p>
            <p className="credentials-success__body">{t('login.credentialsSavedBody')}</p>
          </div>
        ) : (
          <div className="security-form">
            <TextField
              label={t('login.credentialsApiId')}
              value={apiIdInput}
              onChange={(event) => {
                setApiIdInput(event.target.value.replace(/[^\d]/g, '').slice(0, 12));
                setCredentialError(null);
              }}
              placeholder={t('settings.advanced.apiIdPlaceholder')}
              inputMode="numeric"
              autoFocus
            />
            <TextField
              label={t('login.credentialsApiHash')}
              type={showApiHash ? 'text' : 'password'}
              value={apiHashInput}
              onChange={(event) => {
                setApiHashInput(event.target.value.trim().slice(0, 40));
                setCredentialError(null);
              }}
              placeholder={t('settings.advanced.apiHashPlaceholder')}
              className="mono-input"
              trailing={
                <button
                  type="button"
                  className="input-action"
                  aria-label={showApiHash ? t('login.credentialsHide') : t('login.credentialsShow')}
                  title={showApiHash ? t('login.credentialsHide') : t('login.credentialsShow')}
                  onClick={() => setShowApiHash((current) => !current)}
                >
                  <Icon name={showApiHash ? 'eyeOff' : 'eye'} size={16} />
                </button>
              }
            />
            {credentialError ? (
              <div className="notice notice--danger">
                <span className="notice__icon">
                  <Icon name="alertCircle" size={17} />
                </span>
                <div className="notice__text">
                  <p className="notice__body">{credentialError}</p>
                </div>
              </div>
            ) : null}
            {api ? (
              <button
                type="button"
                className="link-button"
                onClick={() => void run(api.app.openExternal('telegramApi'), t('error.op.openExternal'))}
              >
                {t('login.apiKeyNoticeLink')}
                <Icon name="externalLink" size={13} />
              </button>
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  );
}
