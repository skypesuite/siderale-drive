// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Pending-deletion banner shared by the Drive and Transfers pages. Shown only
 * when `drive.deletionState().pending > 0`; the last backend error is turned
 * into a localised, non-technical sentence instead of raw IPC text.
 */
import { useApp } from '../state/AppState';
import type { Lang, TranslateFn } from '../i18n';
import { extractErrorCode, errorTextForCode } from '../lib/errors';
import { formatNumber } from '../lib/format';
import { Icon } from '../lib/icons';
import { Button } from './ui';

function lastErrorText(raw: string | null, lang: Lang, t: TranslateFn): string {
  if (!raw) return t('deletion.errorGeneric');
  const code = extractErrorCode(raw);
  if (code) return errorTextForCode(lang, code);
  // The backend string may contain technical details: never show it verbatim.
  return t('deletion.errorGeneric');
}

export function DeletionNotice() {
  const { t, lang, deletion, refreshDeletion } = useApp();
  const pending = deletion?.pending ?? 0;
  if (pending <= 0) return null;
  const error = lastErrorText(deletion?.lastError ?? null, lang, t);
  return (
    <section className="card notice-card notice-card--warn" role="status" aria-live="polite">
      <span className="notice-card__icon">
        <Icon name="clock" size={20} />
      </span>
      <div className="notice-card__body">
        <h2 className="notice-card__title">{t('deletion.title')}</h2>
        <p className="notice-card__text">{t('deletion.body', { count: formatNumber(pending, lang) })}</p>
        <p className="notice-card__hint">{t('deletion.lastError', { error })}</p>
      </div>
      <div className="notice-card__actions">
        <Button variant="secondary" size="sm" icon="refresh" onClick={() => void refreshDeletion()}>
          {t('deletion.refresh')}
        </Button>
      </div>
    </section>
  );
}
