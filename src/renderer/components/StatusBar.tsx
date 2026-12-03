// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Bottom status bar: connection, mount state, space, live speeds and version. */
import { useApp } from '../state/AppState';
import { formatBytes, formatSpeed } from '../lib/format';
import { Icon } from '../lib/icons';
import { LiveDot } from './ui';

export function StatusBar() {
  const { t, lang, auth, drive, space, transfers, info } = useApp();
  const online = auth.phase === 'online';
  const running = transfers.filter((transfer) => transfer.status === 'running');
  const uploadSpeed = running
    .filter((transfer) => transfer.direction === 'upload')
    .reduce((sum, transfer) => sum + (transfer.speedBps || 0), 0);
  const downloadSpeed = running
    .filter((transfer) => transfer.direction === 'download')
    .reduce((sum, transfer) => sum + (transfer.speedBps || 0), 0);
  const mounted = Boolean(drive?.mounted && drive.letter);

  return (
    <footer className="statusbar" aria-label={t('status.barAria')}>
      <div className="statusbar__group">
        <span className="statusbar__item">
          <LiveDot online={online} label={online ? t('status.connected') : t('status.disconnected')} />
          <span>{online ? t('status.connected') : t('status.disconnected')}</span>
        </span>
        <span className="statusbar__divider" aria-hidden="true" />
        <span className="statusbar__item">
          <Icon name="drive" size={13} />
          <span>{mounted ? t('status.mounted', { letter: drive?.letter ?? '' }) : t('status.unmounted')}</span>
        </span>
      </div>

      <div className="statusbar__group statusbar__group--center">
        <span className="statusbar__item statusbar__space">
          <span className="statusbar__label">{t('status.spaceLabel')}</span>
          <span className="statusbar__value">
            {space ? formatBytes(space.usedBytes, lang) : t('common.notAvailable')}
          </span>
          <span className="statusbar__divider" aria-hidden="true" />
          <span className="statusbar__capacity">{`∞ ${t('status.spaceUnlimited')}`}</span>
        </span>
      </div>

      <div className="statusbar__group statusbar__group--right">
        <span className="statusbar__item" title={t('status.up')}>
          <Icon name="arrowUp" size={12} />
          <span className="statusbar__value">{formatSpeed(uploadSpeed, lang)}</span>
        </span>
        <span className="statusbar__item" title={t('status.down')}>
          <Icon name="arrowDown" size={12} />
          <span className="statusbar__value">{formatSpeed(downloadSpeed, lang)}</span>
        </span>
        <span className="statusbar__divider" aria-hidden="true" />
        <span className="statusbar__item statusbar__version">
          {info ? t('status.version', { version: info.appVersion }) : t('common.notAvailable')}
        </span>
      </div>
    </footer>
  );
}
