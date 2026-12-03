// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Accessible modal dialog: portal to <body>, focus trap, Escape to close and
 * body scroll lock. The confirmation dialog is driven by the app state so any
 * page can `await confirm({...})`.
 */
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../state/AppState';
import { useEscape, useFocusTrap } from '../lib/hooks';
import { Icon } from '../lib/icons';
import { Button, IconButton } from './ui';

export interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
  tone?: 'default' | 'danger';
}

export function Modal({ open, title, description, onClose, children, footer, width = 460, tone = 'default' }: ModalProps) {
  const { t } = useApp();
  const titleId = useId();
  const descId = useId();
  const container = useRef<HTMLDivElement>(null);

  useFocusTrap(open, container);
  useEscape(onClose, open);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal modal--${tone}`}
        style={{ width: `min(${width}px, calc(100vw - 48px))` }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        ref={container}
        tabIndex={-1}
      >
        <header className="modal__head">
          <h2 className="modal__title" id={titleId}>
            {title}
          </h2>
          <IconButton icon="close" label={t('dialog.close')} onClick={onClose} size="sm" />
        </header>
        {description ? (
          <p className="modal__desc" id={descId}>
            {description}
          </p>
        ) : null}
        {children ? <div className="modal__body">{children}</div> : null}
        {footer ? <footer className="modal__foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

/** Renders the pending confirmation requested through `useApp().confirm`. */
export function ConfirmDialog() {
  const { pendingConfirm, resolveConfirm, t } = useApp();
  const request = pendingConfirm;
  return (
    <Modal
      open={Boolean(request)}
      title={request?.title ?? t('dialog.confirmTitle')}
      description={request?.message}
      onClose={() => resolveConfirm(false)}
      tone={request?.danger ? 'danger' : 'default'}
      width={420}
      footer={
        <>
          <Button onClick={() => resolveConfirm(false)}>{request?.cancelLabel ?? t('dialog.cancel')}</Button>
          <Button
            variant={request?.danger ? 'danger' : 'primary'}
            onClick={() => resolveConfirm(true)}
            autoFocus
          >
            {request?.confirmLabel ?? t('dialog.confirm')}
          </Button>
        </>
      }
    >
      {request?.danger ? (
        <p className="modal__hint">
          <Icon name="alertTriangle" size={16} />
          {t('dialog.dangerHint')}
        </p>
      ) : null}
    </Modal>
  );
}
