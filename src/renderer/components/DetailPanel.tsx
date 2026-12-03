// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Right-hand details panel shared by the Drive and Transfers pages. */
import type { ReactNode } from 'react';
import { Icon } from '../lib/icons';
import type { IconName } from '../lib/icons';
import { IconButton } from './ui';

export function DetailPanel({
  open,
  title,
  icon,
  closeLabel,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  icon?: IconName;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <aside className="detail-panel" aria-label={title}>
      <header className="detail-panel__head">
        {icon ? (
          <span className="detail-panel__icon">
            <Icon name={icon} size={17} />
          </span>
        ) : null}
        <h2 className="detail-panel__title">{title}</h2>
        <IconButton icon="close" label={closeLabel} onClick={onClose} size="sm" />
      </header>
      <div className="detail-panel__body">{children}</div>
      {footer ? <footer className="detail-panel__foot">{footer}</footer> : null}
    </aside>
  );
}

/** Empty selection state used by both detail panels. */
export function PanelEmpty({ icon, title, hint }: { icon: IconName; title: string; hint: string }) {
  return (
    <div className="panel-empty">
      <span className="panel-empty__icon">
        <Icon name={icon} size={24} />
      </span>
      <p className="panel-empty__title">{title}</p>
      <p className="panel-empty__hint">{hint}</p>
    </div>
  );
}
