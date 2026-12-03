// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * First-run onboarding overlay: welcome and the encryption decision, with an
 * optional recovery-key export step. Rendered only while onboarding is not
 * completed (the demo backend starts completed, so screenshots are unaffected).
 */
import { useRef, useState } from 'react';
import { useApp } from '../state/AppState';
import type { MessageKey } from '../i18n';
import { Icon, SideraleMark } from '../lib/icons';
import { Button, TextField, cx } from './ui';

type Step = 'welcome' | 'security' | 'recovery';

export function Onboarding() {
  const { t, api, run, toast, completeOnboarding } = useApp();
  const [step, setStep] = useState<Step>('welcome');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [exported, setExported] = useState(false);
  const finished = useRef(false);

  const finish = async (encryptionEnabled: boolean) => {
    if (finished.current) return;
    finished.current = true;
    await completeOnboarding(encryptionEnabled);
  };

  const enableEncryption = async () => {
    if (!api) return;
    if (passphrase.length < 8) {
      setError('onboarding.passphraseTooWeak');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('onboarding.passphraseMismatch');
      return;
    }
    setError(null);
    setBusy(true);
    const result = await run(api.security.enable(passphrase), t('error.op.encryptionEnable'));
    setBusy(false);
    if (!result) return;
    setStep('recovery');
  };

  const exportKey = async () => {
    if (!api) return;
    const result = await run(api.security.exportRecovery(), t('error.op.exportRecovery'));
    const path = typeof result === 'string' ? result : result?.path;
    if (path) {
      setExported(true);
      toast('success', t('onboarding.recoveryDone'), t('onboarding.exportedTo', { path }));
    }
  };

  const steps: Step[] = ['welcome', 'security', 'recovery'];
  const visibleSteps = step === 'recovery' ? 3 : 2;
  const currentIndex = steps.indexOf(step);

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding__backdrop" aria-hidden="true" />
      <div className="onboarding__card">
        <header className="onboarding__head">
          <SideraleMark size={40} />
          <span className="onboarding__step-text">{t('onboarding.step', { current: currentIndex + 1, total: visibleSteps })}</span>
        </header>

        <div className="onboarding__progress" aria-hidden="true">
          {Array.from({ length: visibleSteps }).map((_, index) => (
            <span
              key={index}
              className={cx('onboarding__progress-seg', index <= currentIndex && 'is-on')}
            />
          ))}
        </div>

        {step === 'welcome' ? (
          <div className="onboarding__body">
            <h1 className="onboarding__title" id="onboarding-title">
              {t('onboarding.welcomeTitle')}
            </h1>
            <p className="onboarding__text">{t('onboarding.welcomeBody')}</p>
            <ul className="onboarding__points">
              {(['onboarding.welcomePoint1', 'onboarding.welcomePoint2', 'onboarding.welcomePoint3'] as const).map(
                (key) => (
                  <li key={key}>
                    <span className="onboarding__point-icon">
                      <Icon name="check" size={12} strokeWidth={2.5} />
                    </span>
                    {t(key)}
                  </li>
                ),
              )}
            </ul>
            <div className="onboarding__foot">
              <Button variant="ghost" onClick={() => void finish(false)}>
                {t('onboarding.skip')}
              </Button>
              <Button variant="primary" iconRight="chevronRight" onClick={() => setStep('security')}>
                {t('onboarding.start')}
              </Button>
            </div>
          </div>
        ) : null}

        {step === 'security' ? (
          <div className="onboarding__body">
            <h1 className="onboarding__title" id="onboarding-title">
              {t('onboarding.encryptionTitle')}
            </h1>
            <p className="onboarding__text">{t('onboarding.encryptionBody')}</p>

            <div className="onboarding__warning">
              <Icon name="alertTriangle" size={16} />
              <span>{t('onboarding.encryptionWarning')}</span>
            </div>

            <div className="onboarding__fields">
              <TextField
                label={t('onboarding.passphrase')}
                type="password"
                value={passphrase}
                onChange={(event) => {
                  setPassphrase(event.target.value);
                  setError(null);
                }}
                placeholder={t('settings.security.passphrasePlaceholder')}
                autoComplete="new-password"
                error={error === 'onboarding.passphraseTooWeak' ? t('onboarding.passphraseTooWeak') : null}
              />
              <TextField
                label={t('onboarding.passphraseConfirm')}
                type="password"
                value={confirmPassphrase}
                onChange={(event) => {
                  setConfirmPassphrase(event.target.value);
                  setError(null);
                }}
                placeholder={t('settings.security.passphraseConfirmPlaceholder')}
                autoComplete="new-password"
                error={error === 'onboarding.passphraseMismatch' ? t('onboarding.passphraseMismatch') : null}
              />
            </div>

            <p className="onboarding__note">
              <Icon name="key" size={14} />
              {t('onboarding.recoveryBody')}
            </p>

            <div className="onboarding__foot">
              <Button variant="ghost" onClick={() => void finish(false)}>
                {t('onboarding.encryptionSkip')}
              </Button>
              <Button
                variant="primary"
                icon="lock"
                loading={busy}
                onClick={() => void enableEncryption()}
                disabled={passphrase.length < 8 || passphrase !== confirmPassphrase}
              >
                {t('onboarding.encryptionEnable')}
              </Button>
            </div>
          </div>
        ) : null}

        {step === 'recovery' ? (
          <div className="onboarding__body">
            <h1 className="onboarding__title" id="onboarding-title">
              {t('onboarding.recoveryTitle')}
            </h1>
            <p className="onboarding__text">{t('onboarding.recoveryBody')}</p>
            <div className="onboarding__recovery">
              <span className="onboarding__recovery-icon">
                <Icon name="shieldCheck" size={24} />
              </span>
              <p className="onboarding__recovery-status">
                {exported ? t('onboarding.recoveryDone') : t('onboarding.encryptionEnabled')}
              </p>
              <Button variant="secondary" icon="download" onClick={() => void exportKey()}>
                {t('onboarding.recoveryButton')}
              </Button>
            </div>
            <div className="onboarding__foot">
              <Button variant="primary" iconRight="check" onClick={() => void finish(true)}>
                {t('onboarding.complete')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
