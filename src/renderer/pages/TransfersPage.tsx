// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Transfers page: live queue with filters, row actions and a details panel.
 */
import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useApp } from '../state/AppState';
import type { MessageKey } from '../i18n';
import { formatBytes, formatDateTime, formatDuration, formatPercent, formatSpeed } from '../lib/format';
import { errorTextForCode } from '../lib/errors';
import { useEscape, useMediaQuery } from '../lib/hooks';
import { Icon } from '../lib/icons';
import type { TransferRecord, TransferStatus } from '../../shared/types';
import {
  Button,
  Chip,
  EmptyState,
  FilterChips,
  IconButton,
  MetaRow,
  PageHeader,
  ProgressBar,
  cx,
} from '../components/ui';
import type { ChipTone } from '../components/ui';
import { DetailPanel, PanelEmpty } from '../components/DetailPanel';
import { DeleteConfirmDialog } from '../components/DeleteConfirm';
import { DeletionNotice } from '../components/DeletionNotice';
import { transfersDelete } from '../lib/api-compat';

type FilterId = 'all' | 'active' | 'queued' | 'completed' | 'errors';

const STATUS_RANK: Record<TransferStatus, number> = {
  running: 0,
  queued: 1,
  paused: 2,
  failed: 3,
  canceled: 4,
  completed: 5,
};

function statusMeta(status: TransferStatus, t: (key: MessageKey) => string): { tone: ChipTone; label: string } {
  switch (status) {
    case 'running':
      return { tone: 'accent', label: t('transfers.status.running') };
    case 'queued':
      return { tone: 'muted', label: t('transfers.status.queued') };
    case 'paused':
      return { tone: 'warn', label: t('transfers.status.paused') };
    case 'completed':
      return { tone: 'ok', label: t('transfers.status.completed') };
    case 'failed':
      return { tone: 'danger', label: t('transfers.status.failed') };
    default:
      return { tone: 'neutral', label: t('transfers.status.canceled') };
  }
}

function matchesFilter(transfer: TransferRecord, filter: FilterId): boolean {
  switch (filter) {
    case 'active':
      return transfer.status === 'running' || transfer.status === 'paused';
    case 'queued':
      return transfer.status === 'queued';
    case 'completed':
      return transfer.status === 'completed';
    case 'errors':
      return transfer.status === 'failed' || transfer.status === 'canceled';
    default:
      return true;
  }
}

export function TransfersPage() {
  const {
    t,
    lang,
    api,
    transfers,
    refreshTransfers,
    refreshDeletion,
    run,
    toast,
    confirm,
    copy,
    errorMessage,
  } = useApp();

  const [filter, setFilter] = useState<FilterId>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<{ transfer: TransferRecord; cancelFirst: boolean } | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [panelOpen, setPanelOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 1241px)').matches,
  );

  useEscape(() => setPanelOpen(false), panelOpen);

  // The details panel is an overlay drawer on narrow windows.
  const wideLayout = useMediaQuery('(min-width: 1241px)');
  useEffect(() => {
    if (!wideLayout) setPanelOpen(false);
  }, [wideLayout]);

  // Auto-select the first meaningful row so the details panel is useful.
  useEffect(() => {
    if (selectedId && transfers.some((transfer) => transfer.id === selectedId)) return;
    const preferred =
      transfers.find((transfer) => transfer.status === 'running') ??
      transfers.find((transfer) => transfer.status === 'queued') ??
      transfers.find((transfer) => transfer.status === 'paused') ??
      null;
    setSelectedId(preferred ? preferred.id : null);
  }, [transfers, selectedId]);

  const counts = useMemo(
    () => ({
      all: transfers.length,
      active: transfers.filter((transfer) => matchesFilter(transfer, 'active')).length,
      queued: transfers.filter((transfer) => matchesFilter(transfer, 'queued')).length,
      completed: transfers.filter((transfer) => matchesFilter(transfer, 'completed')).length,
      errors: transfers.filter((transfer) => matchesFilter(transfer, 'errors')).length,
    }),
    [transfers],
  );

  const filtered = useMemo(
    () =>
      transfers
        .filter((transfer) => matchesFilter(transfer, filter))
        .slice()
        .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.updatedAt - a.updatedAt),
    [transfers, filter],
  );

  const selected = useMemo(
    () => transfers.find((transfer) => transfer.id === selectedId) ?? null,
    [transfers, selectedId],
  );

  const running = transfers.filter((transfer) => transfer.status === 'running');
  const totalSpeed = running.reduce((sum, transfer) => sum + (transfer.speedBps || 0), 0);
  const activeCount = running.length;
  const queuedCount = counts.queued;

  const act = async (operation: Promise<unknown>, message: string, errorTitle: string) => {
    const ok = await run(operation.then(() => true), errorTitle);
    if (ok) toast('success', message);
    await refreshTransfers();
  };

  const pause = (transfer: TransferRecord) => {
    if (!api) return;
    void act(api.transfers.pause(transfer.id), t('transfers.pausedToast'), t('error.op.transfer'));
  };

  const resume = (transfer: TransferRecord) => {
    if (!api) return;
    void act(api.transfers.resume(transfer.id), t('transfers.resumedToast'), t('error.op.transfer'));
  };

  const retry = (transfer: TransferRecord) => {
    if (!api) return;
    void act(api.transfers.resume(transfer.id), t('transfers.retryingToast'), t('error.op.transfer'));
  };

  const cancel = async (transfer: TransferRecord) => {
    if (!api) return;
    const confirmed = await confirm({
      title: t('transfers.cancelConfirmTitle'),
      message: t('transfers.cancelConfirmBody', { name: transfer.name }),
      confirmLabel: t('transfers.cancelConfirmAction'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    await act(api.transfers.cancel(transfer.id), t('transfers.canceledToast'), t('error.op.transfer'));
  };

  const cleanCompleted = async () => {
    if (!api) return;
    const ok = await run(api.transfers.clearCompleted().then(() => true), t('error.op.transfersClear'));
    if (ok) toast('success', t('transfers.clearedToast'));
    await refreshTransfers();
  };

  const isCancelAndDelete = (transfer: TransferRecord) =>
    transfer.status === 'running' || transfer.status === 'queued' || transfer.status === 'paused';

  const requestDelete = (transfer: TransferRecord) => {
    setDeleteRequest({ transfer, cancelFirst: isCancelAndDelete(transfer) });
  };

  const performDelete = async () => {
    if (!api || !deleteRequest) return;
    const request = deleteRequest;
    setDeleting(true);
    try {
      await transfersDelete(api, request.transfer.id);
      setSelectedId((current) => (current === request.transfer.id ? null : current));
      await refreshTransfers();
      await refreshDeletion();
      setDeleteRequest(null);
      toast(
        'success',
        request.cancelFirst
          ? t('transfers.cancelDelete.successToast')
          : t('transfers.delete.successToast'),
      );
    } catch (error) {
      toast('error', t('error.op.transferDelete'), errorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  const filterItems = [
    { id: 'all', label: t('transfers.filter.all'), count: counts.all },
    { id: 'active', label: t('transfers.filter.active'), count: counts.active },
    { id: 'queued', label: t('transfers.filter.queued'), count: counts.queued },
    { id: 'completed', label: t('transfers.filter.completed'), count: counts.completed },
    { id: 'errors', label: t('transfers.filter.errors'), count: counts.errors },
  ];

  const emptyCopy: Record<FilterId, { title: MessageKey; hint: MessageKey; icon: 'transfers' | 'checkCircle' | 'alertCircle' }> = {
    all: { title: 'transfers.empty.allTitle', hint: 'transfers.empty.allHint', icon: 'transfers' },
    active: { title: 'transfers.empty.activeTitle', hint: 'transfers.empty.activeHint', icon: 'transfers' },
    queued: { title: 'transfers.empty.queuedTitle', hint: 'transfers.empty.queuedHint', icon: 'clock' as 'transfers' },
    completed: {
      title: 'transfers.empty.completedTitle',
      hint: 'transfers.empty.completedHint',
      icon: 'checkCircle',
    },
    errors: { title: 'transfers.empty.errorsTitle', hint: 'transfers.empty.errorsHint', icon: 'alertCircle' },
  };
  const empty = emptyCopy[filter];

  const selectTransfer = (transfer: TransferRecord) => {
    setSelectedId(transfer.id);
    setPanelOpen(true);
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, transfer: TransferRecord) => {
    // Row action buttons own their keyboard activation.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectTransfer(transfer);
    }
  };

  const renderActions = (transfer: TransferRecord) => {
    const buttons: Array<{
      key: string;
      icon: 'pause' | 'play' | 'close' | 'refresh' | 'trash';
      label: string;
      onClick: () => void;
    }> = [];
    if (transfer.status === 'running') {
      buttons.push({ key: 'pause', icon: 'pause', label: t('transfers.action.pauseAria', { name: transfer.name }), onClick: () => pause(transfer) });
    }
    if (transfer.status === 'paused') {
      buttons.push({ key: 'resume', icon: 'play', label: t('transfers.action.resumeAria', { name: transfer.name }), onClick: () => resume(transfer) });
    }
    if (transfer.status === 'failed' || transfer.status === 'canceled') {
      buttons.push({ key: 'retry', icon: 'refresh', label: t('transfers.action.retryAria', { name: transfer.name }), onClick: () => retry(transfer) });
    }
    if (transfer.status === 'completed') {
      buttons.push({
        key: 'delete',
        icon: 'trash',
        label: t('transfers.action.deleteAria', { name: transfer.name }),
        onClick: () => requestDelete(transfer),
      });
    } else if (isCancelAndDelete(transfer)) {
      buttons.push({
        key: 'cancel-delete',
        icon: 'trash',
        label: t('transfers.action.cancelDeleteAria', { name: transfer.name }),
        onClick: () => requestDelete(transfer),
      });
    }
    if (transfer.status !== 'completed') {
      buttons.push({
        key: 'cancel',
        icon: 'close',
        label: t('transfers.action.cancelAria', { name: transfer.name }),
        onClick: () => void cancel(transfer),
      });
    }
    if (buttons.length === 0) return null;
    return (
      <span className="row-actions">
        {buttons.map((button) => (
          <IconButton
            key={button.key}
            icon={button.icon}
            label={button.label}
            size="sm"
            onClick={button.onClick}
          />
        ))}
      </span>
    );
  };

  const renderPanelActions = (transfer: TransferRecord) => {
    const items: ReactNode[] = [];
    if (transfer.status === 'running') {
      items.push(
        <Button key="pause" variant="secondary" icon="pause" block onClick={() => pause(transfer)}>
          {t('transfers.action.pause')}
        </Button>,
      );
    }
    if (transfer.status === 'paused') {
      items.push(
        <Button key="resume" variant="secondary" icon="play" block onClick={() => resume(transfer)}>
          {t('transfers.action.resume')}
        </Button>,
      );
    }
    if (transfer.status === 'failed' || transfer.status === 'canceled') {
      items.push(
        <Button key="retry" variant="secondary" icon="refresh" block onClick={() => retry(transfer)}>
          {t('transfers.action.retry')}
        </Button>,
      );
    }
    if (transfer.status === 'completed') {
      items.push(
        <Button key="delete" variant="danger" icon="trash" block onClick={() => requestDelete(transfer)}>
          {t('transfers.action.delete')}
        </Button>,
      );
    } else if (isCancelAndDelete(transfer)) {
      items.push(
        <Button key="cancel-delete" variant="danger" icon="trash" block onClick={() => requestDelete(transfer)}>
          {t('transfers.action.cancelDelete')}
        </Button>,
      );
    }
    if (transfer.status !== 'completed') {
      items.push(
        <Button key="cancel" variant="ghost" icon="close" block onClick={() => void cancel(transfer)}>
          {t('transfers.action.cancel')}
        </Button>,
      );
    }
    return items;
  };

  return (
    <div className="page page--split">
      <div className="page__scroll">
        <PageHeader
          title={t('transfers.title')}
          subtitle={t('transfers.subtitle')}
          actions={
            <>
              <Button
                variant="secondary"
                size="sm"
                icon="trash"
                onClick={() => void cleanCompleted()}
                disabled={counts.completed === 0}
              >
                {t('transfers.cleanCompleted')}
              </Button>
              <IconButton
                icon="refresh"
                label={t('common.refresh')}
                tip={t('common.refresh')}
                onClick={() => void refreshTransfers()}
              />
              <IconButton
                icon="panelRight"
                label={panelOpen ? t('drive.panelCloseAria') : t('drive.panelOpenAria')}
                tip={t('common.details')}
                onClick={() => setPanelOpen((current) => !current)}
              />
            </>
          }
        />

        <DeletionNotice />

        <div className="transfers-summary">
          <div className="transfer-metric">
            <span className="transfer-metric__icon transfer-metric__icon--accent">
              <Icon name="activity" size={17} />
            </span>
            <div>
              <span className="transfer-metric__label">{t('transfers.summarySpeed')}</span>
              <span className="transfer-metric__value">{formatSpeed(totalSpeed, lang)}</span>
            </div>
          </div>
          <div className="transfer-metric">
            <span className="transfer-metric__icon transfer-metric__icon--ok">
              <Icon name="upload" size={17} />
            </span>
            <div>
              <span className="transfer-metric__label">{t('transfers.metricActive')}</span>
              <span className="transfer-metric__value">{activeCount}</span>
            </div>
          </div>
          <div className="transfer-metric">
            <span className="transfer-metric__icon transfer-metric__icon--warn">
              <Icon name="clock" size={17} />
            </span>
            <div>
              <span className="transfer-metric__label">{t('transfers.metricQueued')}</span>
              <span className="transfer-metric__value">{queuedCount}</span>
            </div>
          </div>
        </div>

        <div className="transfers-toolbar">
          <FilterChips
            items={filterItems}
            active={filter}
            onChange={(id) => setFilter(id as FilterId)}
            ariaLabel={t('transfers.title')}
          />
          <span className="transfers-toolbar__live">
            <span className="live-dot-wrap is-online">
              <span className="live-dot" aria-hidden="true" />
            </span>
            {t('transfers.live')}
          </span>
        </div>

        <section className="card content-card transfers-card" aria-label={t('transfers.title')}>
          {filtered.length === 0 ? (
            <EmptyState icon={empty.icon} title={t(empty.title)} hint={t(empty.hint)} />
          ) : (
            <div className="table-wrap">
              <table className="data-table transfers-table">
                <caption className="sr-only">{t('transfers.title')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('transfers.table.file')}</th>
                    <th scope="col">{t('transfers.table.progress')}</th>
                    <th scope="col">{t('transfers.table.speed')}</th>
                    <th scope="col">{t('transfers.table.eta')}</th>
                    <th scope="col">{t('transfers.table.status')}</th>
                    <th scope="col" className="is-actions">
                      {t('transfers.table.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((transfer) => {
                    const status = statusMeta(transfer.status, t);
                    const fraction = transfer.size > 0 ? transfer.transferred / transfer.size : 0;
                    const isActive = transfer.status === 'running';
                    return (
                      <tr
                        key={transfer.id}
                        data-entry
                        tabIndex={0}
                        className={cx('transfer-row', selectedId === transfer.id && 'is-selected')}
                        onClick={() => selectTransfer(transfer)}
                        onKeyDown={(event) => onRowKeyDown(event, transfer)}
                      >
                        <td>
                          <span className="transfer-file">
                            <span
                              className={cx(
                                'direction-icon',
                                transfer.direction === 'upload' ? 'direction-icon--up' : 'direction-icon--down',
                              )}
                              title={
                                transfer.direction === 'upload'
                                  ? t('transfers.uploadAria', { name: transfer.name })
                                  : t('transfers.downloadAria', { name: transfer.name })
                              }
                            >
                              <Icon name={transfer.direction === 'upload' ? 'upload' : 'download'} size={15} />
                            </span>
                            <span className="transfer-file__body">
                              <span className="transfer-file__name" title={transfer.name}>
                                {transfer.name}
                              </span>
                              <span className="transfer-file__path mono" title={transfer.path}>
                                {transfer.path}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td>
                          <div className="progress-cell">
                            <div className="progress-cell__top">
                              <span className="progress-cell__percent">{formatPercent(fraction, lang, 0)}</span>
                              <span className="progress-cell__bytes">
                                {formatBytes(transfer.transferred, lang)} / {formatBytes(transfer.size, lang)}
                              </span>
                            </div>
                            <ProgressBar
                              value={fraction}
                              tone={
                                transfer.status === 'completed'
                                  ? 'ok'
                                  : transfer.status === 'failed'
                                    ? 'danger'
                                    : 'accent'
                              }
                              label={t('transfers.table.progress')}
                            />
                          </div>
                        </td>
                        <td className={cx('is-numeric', !isActive && 'is-muted')}>
                          {isActive ? formatSpeed(transfer.speedBps, lang) : t('common.notAvailable')}
                        </td>
                        <td className={cx('is-numeric', !isActive && 'is-muted')}>
                          {isActive ? formatDuration(transfer.etaSec, lang) : t('common.notAvailable')}
                        </td>
                        <td>
                          <Chip tone={status.tone}>{status.label}</Chip>
                        </td>
                        <td className="is-actions">{renderActions(transfer)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <DetailPanel
        open={panelOpen}
        title={t('transfers.panelTitle')}
        icon="transfers"
        closeLabel={t('drive.panelCloseAria')}
        onClose={() => setPanelOpen(false)}
      >
        {selected ? (
          <div className="details">
            <div className="details__identity">
              <span
                className={cx(
                  'direction-icon',
                  'direction-icon--lg',
                  selected.direction === 'upload' ? 'direction-icon--up' : 'direction-icon--down',
                )}
              >
                <Icon name={selected.direction === 'upload' ? 'upload' : 'download'} size={22} />
              </span>
              <div className="details__name-block">
                <p className="details__name" title={selected.name}>
                  {selected.name}
                </p>
                <Chip tone={statusMeta(selected.status, t).tone}>{statusMeta(selected.status, t).label}</Chip>
              </div>
            </div>

            <div className="details__progress">
              <div className="details__progress-head">
                <span className="details__progress-value">
                  {formatPercent(selected.size > 0 ? selected.transferred / selected.size : 0, lang, 0)}
                </span>
                <span className="details__progress-bytes">
                  {formatBytes(selected.transferred, lang)} / {formatBytes(selected.size, lang)}
                </span>
              </div>
              <ProgressBar
                value={selected.size > 0 ? selected.transferred / selected.size : 0}
                tone={selected.status === 'failed' ? 'danger' : selected.status === 'completed' ? 'ok' : 'accent'}
                label={t('transfers.panel.progress')}
              />
            </div>

            <div className="details__section">
              <p className="details__section-title">{t('drive.panel.detailsSection')}</p>
              <dl className="details__list">
                <MetaRow label={t('transfers.panel.direction')}>
                  {selected.direction === 'upload' ? t('transfers.upload') : t('transfers.download')}
                </MetaRow>
                <MetaRow label={t('transfers.panel.path')} mono>
                  <span className="details__path">
                    <span>{selected.path}</span>
                    <IconButton
                      icon="copy"
                      label={t('drive.panel.copyPath')}
                      size="sm"
                      onClick={() => void copy(selected.path, t('drive.panel.copyPath'))}
                    />
                  </span>
                </MetaRow>
                <MetaRow label={t('transfers.panel.size')}>{formatBytes(selected.size, lang)}</MetaRow>
                <MetaRow label={t('transfers.panel.speed')}>
                  {formatSpeed(selected.speedBps, lang)}
                </MetaRow>
                <MetaRow label={t('transfers.panel.eta')}>{formatDuration(selected.etaSec, lang)}</MetaRow>
                <MetaRow label={t('transfers.panel.chunks')}>
                  {t('transfers.ofTotal', {
                    done: selected.chunksDone,
                    total: selected.chunksTotal,
                  })}
                </MetaRow>
                <MetaRow label={t('transfers.panel.created')}>
                  {formatDateTime(selected.createdAt, lang)}
                </MetaRow>
                <MetaRow label={t('transfers.panel.updated')}>
                  {formatDateTime(selected.updatedAt, lang)}
                </MetaRow>
                <MetaRow label={t('transfers.panel.retries')}>{selected.retryCount}</MetaRow>
                {selected.errorCode ? (
                  <MetaRow label={t('transfers.panel.error')} mono>
                    {selected.errorCode}
                  </MetaRow>
                ) : null}
              </dl>
            </div>

            {selected.errorCode ? (
              <div className="notice notice--danger">
                <span className="notice__icon">
                  <Icon name="alertCircle" size={17} />
                </span>
                <div className="notice__text">
                  <p className="notice__title">{t('transfers.errorDetails')}</p>
                  <p className="notice__body">{errorTextForCode(lang, selected.errorCode)}</p>
                </div>
              </div>
            ) : null}

            <div className="details__actions">
              <p className="details__section-title">{t('transfers.panel.actions')}</p>
              {renderPanelActions(selected)}
              {selected.status === 'completed' ? (
                <p className="details__note">{t('transfers.status.completed')}</p>
              ) : null}
            </div>
          </div>
        ) : (
          <PanelEmpty
            icon="transfers"
            title={t('transfers.panelEmptyTitle')}
            hint={t('transfers.panelEmptyBody')}
          />
        )}
      </DetailPanel>

      <DeleteConfirmDialog
        open={deleteRequest !== null}
        title={
          deleteRequest?.cancelFirst
            ? t('transfers.cancelDelete.title')
            : t('transfers.delete.title')
        }
        target={t('transfers.delete.target', {
          name: deleteRequest?.transfer.name ?? t('common.unknown'),
          size: formatBytes(deleteRequest?.transfer.size ?? 0, lang),
        })}
        warning={
          deleteRequest?.cancelFirst
            ? t('transfers.cancelDelete.warning')
            : t('transfers.delete.warning')
        }
        confirmLabel={
          deleteRequest?.cancelFirst
            ? t('transfers.cancelDelete.confirm')
            : t('transfers.delete.confirm')
        }
        busy={deleting}
        onClose={() => {
          if (!deleting) setDeleteRequest(null);
        }}
        onConfirm={() => void performDelete()}
      />
    </div>
  );
}
