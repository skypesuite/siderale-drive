// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Toast stack rendered above every page. */
import { useApp } from '../state/AppState';
import type { ToastKind } from '../state/AppState';
import { Icon } from '../lib/icons';
import type { IconName } from '../lib/icons';
import { cx } from './ui';

const ICONS: Record<ToastKind, IconName> = {
  success: 'checkCircle',
  info: 'info',
  warning: 'alertTriangle',
  error: 'alertCircle',
};

export function ToastStack() {
  const { toasts, dismissToast, t } = useApp();
  return (
    <div className="toasts" role="region" aria-label={t('a11y.toast')} aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className={cx('toast', `toast--${item.kind}`)}>
          <span className="toast__icon">
            <Icon name={ICONS[item.kind]} size={18} />
          </span>
          <div className="toast__text">
            <span className="toast__title">{item.title}</span>
            {item.message ? <span className="toast__message">{item.message}</span> : null}
          </div>
          <button
            type="button"
            className="toast__close"
            aria-label={t('toast.closeAria')}
            onClick={() => dismissToast(item.id)}
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
