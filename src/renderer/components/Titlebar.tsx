// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Custom frameless title bar. The native window controls overlay the right side. */
import { useApp } from '../state/AppState';
import type { MessageKey } from '../i18n';
import type { Route } from '../lib/hooks';
import { SideraleMark } from '../lib/icons';

export const PAGE_LABEL_KEYS: Record<Route, MessageKey> = {
  drive: 'nav.drive',
  transfers: 'nav.transfers',
  sync: 'nav.sync',
  settings: 'nav.settings',
  logs: 'nav.logs',
  about: 'nav.about',
};

export function Titlebar({ route }: { route: Route }) {
  const { t } = useApp();
  return (
    <header className="titlebar" aria-label={t('titlebar.brandAria', { page: t(PAGE_LABEL_KEYS[route]) })}>
      <div className="titlebar__left">
        <span className="titlebar__mark">
          <SideraleMark size={20} badge={false} />
        </span>
        <span className="titlebar__name">{t('app.name')}</span>
      </div>
      <div className="titlebar__safe" aria-hidden="true" />
    </header>
  );
}
