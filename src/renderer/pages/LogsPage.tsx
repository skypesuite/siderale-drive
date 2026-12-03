// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Log page: searchable, filterable activity table with live refresh, export,
 * clear and "open log folder" actions.
 */
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/AppState';
import { formatClock, formatNumber } from '../lib/format';
import { useDebouncedValue, useInterval } from '../lib/hooks';
import { Icon } from '../lib/icons';
import type { LogEntry, LogLevel } from '../../shared/types';
import {
  Button,
  Chip,
  EmptyState,
  FilterChips,
  IconButton,
  PageHeader,
  TextField,
  cx,
} from '../components/ui';
import type { ChipTone } from '../components/ui';

type LevelFilter = 'all' | LogLevel;
const MAX_RENDERED = 300;

const LEVEL_TONES: Record<LogLevel, ChipTone> = {
  debug: 'muted',
  info: 'accent',
  warn: 'warn',
  error: 'danger',
};

function levelLabelKey(level: LogLevel) {
  switch (level) {
    case 'debug':
      return 'logs.level.debug' as const;
    case 'info':
      return 'logs.level.info' as const;
    case 'warn':
      return 'logs.level.warn' as const;
    default:
      return 'logs.level.error' as const;
  }
}

export function LogsPage() {
  const { t, lang, api, logs, refreshLogs, run, toast, confirm } = useApp();
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [live, setLive] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 150);

  useEffect(() => {
    void refreshLogs().finally(() => setLoaded(true));
  }, [refreshLogs]);

  useInterval(() => {
    if (live) void refreshLogs();
  }, live ? 1500 : null);

  const counts = useMemo(
    () => ({
      all: logs.length,
      debug: logs.filter((entry) => entry.level === 'debug').length,
      info: logs.filter((entry) => entry.level === 'info').length,
      warn: logs.filter((entry) => entry.level === 'warn').length,
      error: logs.filter((entry) => entry.level === 'error').length,
    }),
    [logs],
  );

  const filtered = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase();
    return logs.filter((entry: LogEntry) => {
      if (level !== 'all' && entry.level !== level) return false;
      if (!query) return true;
      return entry.message.toLowerCase().includes(query) || entry.scope.toLowerCase().includes(query);
    });
  }, [logs, level, debouncedSearch]);

  const rendered = filtered.slice(0, MAX_RENDERED);

  const exportLog = async () => {
    if (!api) return;
    const path = await run(api.logs.export(), t('logs.exportError'));
    if (path) toast('success', t('logs.exported', { path }));
  };

  const clearLog = async () => {
    if (!api) return;
    const confirmed = await confirm({
      title: t('logs.clearConfirmTitle'),
      message: t('logs.clearConfirmBody'),
      confirmLabel: t('logs.clearConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    const ok = await run(api.logs.clear().then(() => true), t('logs.clearError'));
    if (!ok) return;
    toast('success', t('logs.clearedToast'));
    await refreshLogs();
  };

  const openLogFolder = () => {
    if (!api) return;
    void run(api.app.openLogDir(), t('logs.folderError'));
  };

  return (
    <div className="page page--scroll">
      <div className="page__scroll">
        <PageHeader
          title={t('logs.title')}
          subtitle={t('logs.subtitle')}
          actions={
            <>
              <Button
                variant={live ? 'secondary' : 'ghost'}
                size="sm"
                icon={live ? 'pause' : 'play'}
                onClick={() => setLive((current) => !current)}
                aria-pressed={!live}
              >
                {live ? t('logs.pause') : t('logs.resume')}
              </Button>
              <IconButton
                icon="download"
                label={t('logs.export')}
                tip={t('logs.export')}
                onClick={() => void exportLog()}
              />
              <IconButton
                icon="trash"
                label={t('logs.clear')}
                tip={t('logs.clear')}
                onClick={() => void clearLog()}
              />
              <IconButton
                icon="folderOpen"
                label={t('logs.openFolder')}
                tip={t('logs.openFolder')}
                onClick={openLogFolder}
              />
            </>
          }
        />

        <div className="logs-toolbar">
          <div className="logs-toolbar__search">
            <TextField
              icon="search"
              value={search}
              onChange={(event) => setSearch(event.target.value.slice(0, 120))}
              placeholder={t('logs.searchPlaceholder')}
              aria-label={t('logs.searchAria')}
            />
          </div>
          <FilterChips
            items={[
              { id: 'all', label: t('logs.level.all'), count: counts.all },
              { id: 'debug', label: t('logs.level.debug'), count: counts.debug },
              { id: 'info', label: t('logs.level.info'), count: counts.info },
              { id: 'warn', label: t('logs.level.warn'), count: counts.warn },
              { id: 'error', label: t('logs.level.error'), count: counts.error },
            ]}
            active={level}
            onChange={(id) => setLevel(id as LevelFilter)}
            ariaLabel={t('logs.title')}
          />
          <span className={cx('logs-live', live ? 'is-live' : 'is-paused')}>
            <span className="live-dot-wrap">
              <span className="live-dot" aria-hidden="true" />
            </span>
            {live ? t('logs.live') : t('logs.paused')}
          </span>
        </div>

        <section className="card content-card logs-card" aria-label={t('logs.title')}>
          {!loaded ? (
            <div className="logs-loading" aria-busy="true" aria-label={t('common.loading')}>
              {Array.from({ length: 8 }).map((_, index) => (
                <div className="logs-loading__row" key={index}>
                  <span className="skeleton skeleton--line skeleton--narrow" />
                  <span className="skeleton skeleton--line skeleton--wide" />
                </div>
              ))}
            </div>
          ) : rendered.length === 0 ? (
            <EmptyState
              icon={logs.length === 0 ? 'logs' : 'search'}
              title={logs.length === 0 ? t('logs.emptyTitle') : t('logs.emptyFilterTitle')}
              hint={logs.length === 0 ? t('logs.emptyHint') : t('logs.emptyFilterHint')}
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table logs-table">
                <caption className="sr-only">{t('logs.title')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="logs-col--time">
                      {t('logs.column.time')}
                    </th>
                    <th scope="col" className="logs-col--level">
                      {t('logs.column.level')}
                    </th>
                    <th scope="col" className="logs-col--scope">
                      {t('logs.column.scope')}
                    </th>
                    <th scope="col">{t('logs.column.message')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rendered.map((entry) => (
                    <tr key={entry.id} className={cx('log-row', `log-row--${entry.level}`)}>
                      <td className="log-row__time mono">{formatClock(entry.ts, lang)}</td>
                      <td>
                        <Chip tone={LEVEL_TONES[entry.level]} className="chip--tiny">
                          {t(levelLabelKey(entry.level))}
                        </Chip>
                      </td>
                      <td className="log-row__scope mono">{entry.scope}</td>
                      <td className="log-row__message mono">{entry.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer className="logs-footer">
            <span>
              {t('logs.count', {
                shown: formatNumber(rendered.length, lang),
                total: formatNumber(filtered.length, lang),
              })}
            </span>
            {filtered.length > MAX_RENDERED ? <span>{t('logs.capped')}</span> : null}
            <span className="logs-footer__spacer" />
            <span className="logs-footer__hint">
              <Icon name={live ? 'activity' : 'pause'} size={13} />
              {live ? t('logs.autoRefreshHint') : t('logs.paused')}
            </span>
          </footer>
        </section>
      </div>
    </div>
  );
}
