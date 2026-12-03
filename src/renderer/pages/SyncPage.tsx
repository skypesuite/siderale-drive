// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Sync page: read-only explanation, scan state, channel selection and the
 * grouped-by-type preview of the indexed media.
 */
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/AppState';
import { errorTextForCode } from '../lib/errors';
import { classifySyncCheckResult } from '../lib/sync-check';
import { formatDateTime, formatNumber } from '../lib/format';
import { Icon } from '../lib/icons';
import type { SyncChannel, SyncCheckResult } from '../../shared/types';
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  PageHeader,
  ProgressBar,
  SectionCard,
  cx,
} from '../components/ui';

const PREVIEW_SPLIT = { images: 0.58, videos: 0.24, documents: 0.14, audio: 0.04 } as const;

interface SyncCheckApi {
  check?: () => Promise<SyncCheckResult>;
}

function channelKindKey(kind: SyncChannel['kind']) {
  switch (kind) {
    case 'saved':
      return 'sync.channelKind.saved' as const;
    case 'group':
      return 'sync.channelKind.group' as const;
    default:
      return 'sync.channelKind.channel' as const;
  }
}

export function SyncPage() {
  const { t, lang, api, sync, channels, refreshSync, run, toast, errorMessage } = useApp();
  const [localChannels, setLocalChannels] = useState<SyncChannel[]>(channels);
  const [rescanning, setRescanning] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setLocalChannels(channels);
  }, [channels]);

  useEffect(() => {
    void refreshSync();
  }, [refreshSync]);

  const selectedChannels = useMemo(
    () => localChannels.filter((channel) => channel.selected),
    [localChannels],
  );
  const selectedCount = selectedChannels.length;
  const scanning = Boolean(sync?.scanning) || rescanning;

  const preview = useMemo(() => {
    const total = selectedChannels.reduce((sum, channel) => sum + channel.mediaCount, 0);
    return {
      total,
      images: Math.round(total * PREVIEW_SPLIT.images),
      videos: Math.round(total * PREVIEW_SPLIT.videos),
      documents: Math.round(total * PREVIEW_SPLIT.documents),
      audio: Math.round(total * PREVIEW_SPLIT.audio),
    };
  }, [selectedChannels]);

  const applySelection = async (next: SyncChannel[]) => {
    if (!api) return;
    const ids = next.filter((channel) => channel.selected).map((channel) => channel.id);
    try {
      const result = await api.sync.select(ids);
      setLocalChannels(result);
    } catch (error) {
      toast('error', t('error.op.syncSelect'), errorMessage(error));
    }
  };

  const toggleChannel = (channel: SyncChannel) => {
    void applySelection(
      localChannels.map((item) =>
        item.id === channel.id ? { ...item, selected: !item.selected } : item,
      ),
    );
  };

  const selectAll = () => {
    void applySelection(localChannels.map((channel) => ({ ...channel, selected: true })));
  };

  const selectNone = () => {
    void applySelection(localChannels.map((channel) => ({ ...channel, selected: false })));
  };

  /**
   * Asks the backend to pull/merge index changes made by other devices (new
   * 1.0.2 sync.check API). Kept separate from "Rianalizza", which only rescans
   * Telegram media in read-only mode. The API may be absent on older builds:
   * in that case a translated "not supported" warning is shown instead.
   */
  const checkForChanges = async () => {
    if (!api || checking) return;
    const check = (api.sync as unknown as SyncCheckApi).check;
    if (typeof check !== 'function') {
      toast('warning', t('error.op.syncCheck'), errorTextForCode(lang, 'E_NOT_SUPPORTED'));
      return;
    }
    setChecking(true);
    try {
      const result = await run(check.call(api.sync), t('error.op.syncCheck'));
      await refreshSync();
      if (!result) return;
      const outcome = classifySyncCheckResult(result);
      if (outcome.kind === 'offline') {
        // Same localized E_NOT_AUTHENTICATED message (message + hint) as elsewhere.
        toast('warning', t('sync.checkOfflineTitle'), errorTextForCode(lang, 'E_NOT_AUTHENTICATED'));
      } else if (outcome.kind === 'merged') {
        toast(
          'success',
          t('sync.checkMergedTitle'),
          t('sync.checkMergedBody', { generation: outcome.generation }),
        );
      } else {
        toast('info', t('sync.checkNoChangesTitle'), t('sync.checkNoChangesBody'));
      }
    } finally {
      setChecking(false);
    }
  };

  const rescan = async () => {
    if (!api) return;
    setRescanning(true);
    const ok = await run(api.sync.rescan().then(() => true), t('error.op.syncRescan'));
    await refreshSync();
    setRescanning(false);
    if (ok) {
      const next = await api.sync.state().catch(() => null);
      toast(
        'success',
        t('sync.scanDone'),
        next ? t('sync.scanDoneToast', { count: formatNumber(next.indexedMessages, lang) }) : undefined,
      );
    }
  };

  return (
    <div className="page page--scroll">
      <div className="page__scroll">
        <PageHeader
          title={t('sync.title')}
          subtitle={t('sync.subtitle')}
          actions={
            <Chip tone={sync?.enabled ? 'ok' : 'muted'} dot>
              {sync?.enabled ? t('sync.enabled') : t('sync.disabled')}
            </Chip>
          }
        />

        <section className="card sync-explainer">
          <div className="sync-explainer__main">
            <span className="sync-explainer__icon">
              <Icon name="sync" size={22} />
            </span>
            <div>
              <h2 className="sync-explainer__title">{t('sync.explanationTitle')}</h2>
              <p className="sync-explainer__body">{t('sync.explanationBody')}</p>
            </div>
          </div>
          <ul className="sync-points">
            {(['sync.pointReadOnly', 'sync.pointOrganized', 'sync.pointNoReupload'] as const).map((key) => (
              <li className="sync-point" key={key}>
                <span className="sync-point__icon">
                  <Icon name="check" size={12} strokeWidth={2.5} />
                </span>
                {t(key)}
              </li>
            ))}
          </ul>
        </section>

        <div className="sync-grid">
          <SectionCard title={t('sync.scanTitle')} className="sync-scan">
            <dl className="sync-stats">
              <div className="sync-stat">
                <dt>{t('sync.indexed')}</dt>
                <dd>{formatNumber(sync?.indexedMessages ?? 0, lang)}</dd>
              </div>
              <div className="sync-stat">
                <dt>{t('sync.selectedChannels')}</dt>
                <dd>{formatNumber(sync?.selectedCount ?? selectedCount, lang)}</dd>
              </div>
              <div className="sync-stat">
                <dt>{t('sync.lastScan')}</dt>
                <dd className="sync-stat__date">
                  {sync?.lastScanAt ? formatDateTime(sync.lastScanAt, lang) : t('sync.neverScanned')}
                </dd>
              </div>
            </dl>
            {scanning ? (
              <div className="sync-scanning" role="status">
                <div className="sync-scanning__head">
                  <span>{t('sync.scanning')}</span>
                  <span className="sync-scanning__hint">{t('sync.scanningHint')}</span>
                </div>
                <ProgressBar value={0.55} className="progress--indeterminate" label={t('sync.scanning')} />
              </div>
            ) : null}
            <div className="sync-scan__actions">
              <Button
                variant="primary"
                icon="refresh"
                onClick={() => void rescan()}
                loading={scanning}
                disabled={selectedCount === 0}
              >
                {scanning ? t('sync.scanning') : t('sync.rescan')}
              </Button>
              <span className="sync-scan__hint">{t('sync.manageHint')}</span>
            </div>
          </SectionCard>

          <SectionCard title={t('sync.previewTitle')} subtitle={t('sync.previewHint')} className="sync-preview">
            <div className="preview-chips">
              {(
                [
                  { key: 'images', label: 'sync.preview.images', icon: 'image', count: preview.images },
                  { key: 'videos', label: 'sync.preview.videos', icon: 'video', count: preview.videos },
                  { key: 'documents', label: 'sync.preview.documents', icon: 'document', count: preview.documents },
                  { key: 'audio', label: 'sync.preview.audio', icon: 'audio', count: preview.audio },
                ] as const
              ).map((item) => (
                <div className="preview-chip" key={item.key}>
                  <span className={cx('preview-chip__icon', `preview-chip__icon--${item.key}`)}>
                    <Icon name={item.icon} size={16} />
                  </span>
                  <div className="preview-chip__body">
                    <span className="preview-chip__label">{t(item.label)}</span>
                    <span className="preview-chip__value">{formatNumber(item.count, lang)}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="preview-summary">
              <span className="preview-summary__label">{t('sync.selectedSummary', { count: selectedCount })}</span>
              <span className="preview-summary__total">{formatNumber(preview.total, lang)}</span>
            </div>
          </SectionCard>
        </div>

        <SectionCard
          title={t('sync.checkTitle')}
          subtitle={t('sync.checkHint')}
          className="sync-check"
          actions={
            <Button
              variant="secondary"
              icon="search"
              loading={checking}
              disabled={scanning}
              onClick={() => void checkForChanges()}
            >
              {checking ? t('sync.checking') : t('sync.checkAction')}
            </Button>
          }
        />

        <SectionCard
          title={t('sync.channelsTitle')}
          subtitle={t('sync.channelsSubtitle')}
          actions={
            <div className="sync-channels__actions">
              <Button variant="ghost" size="sm" onClick={selectAll} disabled={selectedCount === localChannels.length}>
                {t('sync.selectAll')}
              </Button>
              <Button variant="ghost" size="sm" onClick={selectNone} disabled={selectedCount === 0}>
                {t('sync.deselectAll')}
              </Button>
            </div>
          }
        >
          {localChannels.length === 0 ? (
            <EmptyState icon="sync" title={t('sync.channelsEmpty')} hint={t('sync.channelsEmptyHint')} />
          ) : (
            <ul className="channel-list">
              {localChannels.map((channel) => (
                <li className={cx('channel-row', channel.selected && 'is-selected')} key={channel.id}>
                  <Checkbox
                    checked={channel.selected}
                    onChange={() => toggleChannel(channel)}
                    label={t('sync.channelToggleAria', { name: channel.title })}
                  />
                  <span className={cx('channel-row__icon', `channel-row__icon--${channel.kind}`)}>
                    <Icon
                      name={channel.kind === 'saved' ? 'star' : channel.kind === 'group' ? 'user' : 'globe'}
                      size={16}
                    />
                  </span>
                  <div className="channel-row__text">
                    <span className="channel-row__title">{channel.title}</span>
                    <span className="channel-row__meta">
                      <Chip tone="muted" className="chip--tiny">
                        {t(channelKindKey(channel.kind))}
                      </Chip>
                      <span>{t('sync.mediaCount', { count: formatNumber(channel.mediaCount, lang) })}</span>
                      {channel.lastMessageAt ? (
                        <span>
                          {t('sync.lastMessage')}: {formatDateTime(channel.lastMessageAt, lang)}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <span className="channel-row__status">
                    {channel.selected ? (
                      <Chip tone="ok" className="chip--tiny">
                        {t('common.selected')}
                      </Chip>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <div className="sync-grid sync-grid--warnings">
          <section className="card warning-card" aria-label={t('sync.warningTitle')}>
            <span className="warning-card__icon">
              <Icon name="shield" size={20} />
            </span>
            <h2 className="warning-card__title">{t('sync.warningTitle')}</h2>
            <p className="warning-card__body">{t('sync.warningBody')}</p>
          </section>
          <section className="card warning-card warning-card--info" aria-label={t('sync.privacyTitle')}>
            <span className="warning-card__icon">
              <Icon name="lock" size={20} />
            </span>
            <h2 className="warning-card__title">{t('sync.privacyTitle')}</h2>
            <p className="warning-card__body">{t('sync.privacyBody')}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
