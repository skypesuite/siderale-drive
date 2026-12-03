// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Mandatory confirmation dialog for the destructive 1.1.0 actions. It always
 * shows what is about to be deleted (name or number of items plus the formatted
 * total size) and the explicit "cannot be undone" warning, with a danger
 * "Delete" button. Built on the shared accessible Modal (role="dialog", focus
 * trap, Escape, busy/disabled handling).
 */
import { useApp } from '../state/AppState';
import { Icon } from '../lib/icons';
import { Button } from './ui';
import { Modal } from './Modal';

export function DeleteConfirmDialog({
  open,
  title,
  target,
  warning,
  confirmLabel,
  busy = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  /** Name/«items» line, e.g. "«report.pdf» (12,4 MB)". */
  target: string;
  /** Explicit "definitively deleted... cannot be undone" sentence. */
  warning: string;
  confirmLabel: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useApp();
  return (
    <Modal
      open={open}
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
      tone="danger"
      width={460}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" icon="trash" loading={busy} onClick={onConfirm}>
            {busy ? t('common.loading') : confirmLabel}
          </Button>
        </>
      }
    >
      <p className="delete-confirm__target">{target}</p>
      <div className="delete-confirm__warning" role="alert">
        <Icon name="alertTriangle" size={17} />
        <p>{warning}</p>
      </div>
    </Modal>
  );
}
