// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Startup passphrase prompt (1.1.0). When encryption is enabled and the vault
 * is locked, this non-login-blocking modal asks for the passphrase, unlocks the
 * vault, updates the shared security state and tries to mount the drive when it
 * is not mounted yet. It is rendered by the shell so it also appears while the
 * user is on the Drive or Settings pages, and it can be re-opened later from
 * Settings through `UNLOCK_PROMPT_EVENT`.
 */
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useApp } from '../state/AppState';
import { UNLOCK_PROMPT_EVENT } from '../lib/api-compat';
import { Icon } from '../lib/icons';
import { Button, TextField } from './ui';
import { Modal } from './Modal';

const FORM_ID = 'siderale-unlock-form';

export function UnlockPrompt() {
  const {
    t,
    api,
    drive,
    settings,
    security,
    applySecurity,
    refreshDrive,
    toast,
    errorMessage,
  } = useApp();

  const [dismissed, setDismissed] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locked = Boolean(security?.encryptionEnabled && security.locked);
  const open = locked && !dismissed;

  // Let Settings (or any other page) bring the prompt back after "Later".
  useEffect(() => {
    const reopen = () => setDismissed(false);
    window.addEventListener(UNLOCK_PROMPT_EVENT, reopen);
    return () => window.removeEventListener(UNLOCK_PROMPT_EVENT, reopen);
  }, []);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!api || busy) return;
    if (passphrase.trim().length === 0) {
      setError(t('unlock.required'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await api.security.unlock(passphrase);
      applySecurity(next);
      setPassphrase('');
      setDismissed(true);
      toast('success', t('unlock.successToast'));
      if (!drive?.mounted) {
        try {
          const status = await api.drive.mount();
          await refreshDrive();
          const letter = (status.letter ?? settings.driveLetter).toUpperCase();
          if (status.mounted) toast('success', t('unlock.mountedToast', { letter }));
        } catch (mountError) {
          toast('error', t('error.op.mount'), errorMessage(mountError));
        }
      }
    } catch (unlockError) {
      // IPC errors carry a stable code; `errorMessage` returns a localised text.
      setError(errorMessage(unlockError));
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (!busy) setDismissed(true);
  };

  return (
    <Modal
      open={open}
      title={t('unlock.title')}
      description={t('unlock.body')}
      onClose={close}
      width={460}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            {t('unlock.later')}
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" icon="unlock" loading={busy}>
            {t('unlock.submit')}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className="security-form" onSubmit={(event) => void submit(event)}>
        <TextField
          label={t('unlock.passphrase')}
          type={show ? 'text' : 'password'}
          value={passphrase}
          onChange={(event) => {
            setPassphrase(event.target.value);
            setError(null);
          }}
          placeholder={t('unlock.placeholder')}
          autoComplete="current-password"
          autoFocus
          icon="lock"
          trailing={
            <button
              type="button"
              className="input-action"
              aria-label={show ? t('unlock.hide') : t('unlock.show')}
              title={show ? t('unlock.hide') : t('unlock.show')}
              onClick={() => setShow((current) => !current)}
            >
              <Icon name={show ? 'eyeOff' : 'eye'} size={16} />
            </button>
          }
          error={error}
        />
        <p className="settings-note">{t('unlock.hint')}</p>
      </form>
    </Modal>
  );
}
