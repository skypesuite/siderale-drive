// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Left navigation sidebar with brand, pages and the connected account card. */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../state/AppState';
import type { MessageKey } from '../i18n';
import type { Route } from '../lib/hooks';
import { Icon, SideraleMark } from '../lib/icons';
import type { IconName } from '../lib/icons';
import { Chip, LiveDot, cx } from './ui';

interface NavItem {
  route: Route;
  icon: IconName;
  label: MessageKey;
}

const NAV_ITEMS: NavItem[] = [
  { route: 'drive', icon: 'drive', label: 'nav.drive' },
  { route: 'transfers', icon: 'transfers', label: 'nav.transfers' },
  { route: 'sync', icon: 'sync', label: 'nav.sync' },
  { route: 'settings', icon: 'settings', label: 'nav.settings' },
  { route: 'logs', icon: 'logs', label: 'nav.logs' },
  { route: 'about', icon: 'about', label: 'nav.about' },
];

export function Sidebar({ route, navigate }: { route: Route; navigate: (route: Route) => void }) {
  const { t, auth, drive, api, confirm, run } = useApp();
  const account = auth.account;
  const online = auth.phase === 'online';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const logoutAccount = async (): Promise<void> => {
    setMenuOpen(false);
    const confirmed = await confirm({
      title: t('settings.account.logoutConfirmTitle'),
      message: t('settings.account.logoutConfirmBody'),
      confirmLabel: t('settings.account.logoutConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed || !api) return;
    await run(api.auth.logout(), t('error.op.logout'));
  };

  return (
    <aside className="sidebar" aria-label={t('a11y.sidebar')}>
      <div className="sidebar__brand">
        <SideraleMark size={30} />
        <div className="sidebar__wordmark">
          <span className="sidebar__name">{t('app.name')}</span>
          <span className="sidebar__tagline">{t('sidebar.brandTagline')}</span>
        </div>
      </div>

      <nav className="nav" aria-label={t('sidebar.navLabel')}>
        {NAV_ITEMS.map((item) => {
          const active = item.route === route;
          return (
            <button
              key={item.route}
              type="button"
              className={cx('nav__item', active && 'is-active')}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.route)}
            >
              <span className="nav__indicator" aria-hidden="true" />
              <Icon name={item.icon} size={19} />
              <span className="nav__label">{t(item.label)}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar__spacer" />

      <div className="account-card">
        <div className="account-card__top">
          <span
            className="avatar"
            style={{ background: account?.avatarColor ?? '#2F6FED' }}
            aria-hidden="true"
          >
            {account?.initials ?? 'SD'}
          </span>
          <div className="account-card__text">
            <span className="account-card__name">{account?.displayName ?? t('common.unknown')}</span>
            <span className="account-card__plan">
              <Chip tone="accent" className="chip--tiny">
                {account?.premium ? t('sidebar.plan.premium') : t('sidebar.plan.free')}
              </Chip>
            </span>
          </div>
          <div className="account-card__menu" ref={menuRef}>
            <button
              type="button"
              className="account-card__settings"
              aria-label={t('sidebar.accountMenu')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title={t('sidebar.accountMenu')}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name="chevronDown" size={16} />
            </button>
            {menuOpen ? (
              <div className="account-menu" role="menu" aria-label={t('sidebar.accountMenu')}>
                <button
                  type="button"
                  role="menuitem"
                  className="account-menu__item"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('settings');
                  }}
                >
                  <Icon name="settings" size={15} />
                  <span>{t('sidebar.accountSettings')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="account-menu__item account-menu__item--danger"
                  onClick={() => void logoutAccount()}
                >
                  <Icon name="logOut" size={15} />
                  <span>{t('sidebar.accountLogout')}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
        <div className="account-card__status">
          <span className="account-card__connection">
            <LiveDot online={online} label={online ? t('sidebar.connection.online') : t('sidebar.connection.offline')} />
            <span>{online ? t('sidebar.connection.online') : t('sidebar.connection.offline')}</span>
          </span>
          <span className="account-card__drive">
            {drive?.mounted && drive.letter
              ? t('sidebar.driveLetter', { letter: drive.letter })
              : t('drive.unmounted')}
          </span>
        </div>
      </div>
    </aside>
  );
}
