// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Drive page: mount controls, space gauge, folder grid, files table and the
 * right-hand file details panel.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useApp } from '../state/AppState';
import type { MessageKey } from '../i18n';
import { kindMessageKey } from '../i18n';
import { formatBytes, formatDate, formatDateTime, formatNumber } from '../lib/format';
import { formatSpaceReminder, formatSpaceSummary, isSpaceOverReminder } from '../lib/space';
import { useEscape, useMediaQuery } from '../lib/hooks';
import { createLiveRefresh, createRequestSequencer } from '../lib/live-refresh';
import { Icon, kindIcon } from '../lib/icons';
import type { IndexEntry } from '../../shared/types';
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  MetaRow,
  PageHeader,
  Skeleton,
  StatTile,
  cx,
} from '../components/ui';
import type { ChipTone } from '../components/ui';
import { DetailPanel, PanelEmpty } from '../components/DetailPanel';
import { ActionMenu } from '../components/ActionMenu';
import { DeleteConfirmDialog } from '../components/DeleteConfirm';
import { DeletionNotice } from '../components/DeletionNotice';
import { Modal } from '../components/Modal';
import { driveRemove } from '../lib/api-compat';

const ROOT = '\\';

type Busy = 'mount' | 'unmount' | null;

function statusMeta(status: IndexEntry['status'], t: (key: MessageKey) => string): { tone: ChipTone; label: string } {
  switch (status) {
    case 'uploading':
      return { tone: 'accent', label: t('drive.status.uploading') };
    case 'pending':
      return { tone: 'warn', label: t('drive.status.pending') };
    case 'error':
      return { tone: 'danger', label: t('drive.status.error') };
    default:
      return { tone: 'ok', label: t('drive.status.ready') };
  }
}

function DriveDetails({
  entry,
  basePath,
  onOpenFolder,
  onOpenFile,
  onReveal,
  onDelete,
  onClose,
}: {
  entry: IndexEntry;
  basePath: string;
  onOpenFolder: (name: string) => void;
  onOpenFile: (entry: IndexEntry) => void;
  onReveal: (entry: IndexEntry) => void;
  onDelete: (entry: IndexEntry) => void;
  onClose: () => void;
}) {
  const { t, lang, copy, settings } = useApp();
  const status = statusMeta(entry.status, t);
  const encrypted = entry.encrypted || settings.encryptionEnabled;
  const path = basePath === ROOT ? `${ROOT}${entry.name}` : `${basePath}${ROOT}${entry.name}`;
  const isFolder = entry.type === 'folder';

  return (
    <div className="details">
      <div className="details__identity">
        <span className={cx('kind-icon', 'kind-icon--lg', `kind-icon--${entry.kind}`)}>
          <Icon name={kindIcon(entry.kind)} size={24} />
        </span>
        <div className="details__name-block">
          <p className="details__name" title={entry.name}>
            {entry.name}
          </p>
          <Chip tone={status.tone}>{status.label}</Chip>
        </div>
      </div>

      <div className="details__section">
        <p className="details__section-title">{t('drive.panel.detailsSection')}</p>
        <dl className="details__list">
          <MetaRow label={t('drive.panel.type')}>{t(kindMessageKey(entry.kind))}</MetaRow>
          <MetaRow label={t('drive.panel.size')}>
            {isFolder ? t('common.notAvailable') : formatBytes(entry.size, lang)}
          </MetaRow>
          <MetaRow label={t('drive.panel.modified')}>{formatDateTime(entry.mtime, lang)}</MetaRow>
          <MetaRow label={t('drive.panel.chunks')}>
            {isFolder ? t('common.notAvailable') : formatNumber(entry.chunks, lang)}
          </MetaRow>
          <MetaRow label={t('drive.panel.path')} mono>
            <span className="details__path">
              <span>{path}</span>
              <IconButton
                icon="copy"
                label={t('drive.panel.copyPath')}
                size="sm"
                onClick={() => void copy(path, t('drive.panel.path'))}
              />
            </span>
          </MetaRow>
        </dl>
      </div>

      <div className="details__section">
        <p className="details__section-title">{t('drive.panel.integrity')}</p>
        <div className={cx('integrity-card', encrypted ? 'is-encrypted' : 'is-plain')}>
          <span className="integrity-card__icon">
            <Icon name={encrypted ? 'lock' : 'unlock'} size={16} />
          </span>
          <div>
            <p className="integrity-card__title">
              {encrypted ? t('drive.panel.encrypted') : t('drive.panel.plain')}
            </p>
            <p className="integrity-card__hint">
              {encrypted ? t('drive.panel.encryptedHint') : t('drive.panel.plainHint')}
            </p>
          </div>
        </div>
        {!isFolder ? (
          <div className="sha-block">
            <div className="sha-block__head">
              <span className="sha-block__label">{t('drive.panel.sha')}</span>
              {entry.sha256 ? (
                <IconButton
                  icon="copy"
                  label={t('drive.panel.copySha')}
                  size="sm"
                  onClick={() => void copy(entry.sha256 ?? '', 'SHA-256')}
                />
              ) : null}
            </div>
            <code className={cx('sha-block__value', !entry.sha256 && 'is-empty')}>
              {entry.sha256 ?? t('drive.panel.shaMissing')}
            </code>
          </div>
        ) : null}
      </div>

      <div className="details__actions">
        <p className="details__section-title">{t('drive.panel.actionsSection')}</p>
        {isFolder ? (
          <Button variant="primary" icon="folderOpen" block onClick={() => onOpenFolder(entry.name)}>
            {t('drive.panel.open')}
          </Button>
        ) : (
          <Button variant="primary" icon="file" block onClick={() => onOpenFile(entry)}>
            {t('drive.panel.open')}
          </Button>
        )}
        <Button variant="secondary" icon="externalLink" block onClick={() => onReveal(entry)}>
          {t('drive.panel.show')}
        </Button>
        <Button variant="danger" icon="trash" block onClick={() => onDelete(entry)}>
          {t('drive.action.delete')}
        </Button>
        <Button variant="ghost" icon="close" block onClick={onClose}>
          {t('drive.panel.close')}
        </Button>
      </div>
    </div>
  );
}

export function DrivePage() {
  const {
    t,
    lang,
    api,
    drive,
    space,
    settings,
    refreshDrive,
    refreshDeletion,
    run,
    toast,
    errorMessage,
  } = useApp();

  const [path, setPath] = useState<string>(ROOT);
  const [entries, setEntries] = useState<IndexEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteTargets, setDeleteTargets] = useState<IndexEntry[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [panelOpen, setPanelOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 1241px)').matches,
  );
  const [busy, setBusy] = useState<Busy>(null);
  const [installingDriver, setInstallingDriver] = useState(false);
  const [confirmUnmount, setConfirmUnmount] = useState(false);
  const requestSequence = useMemo(() => createRequestSequencer(), []);
  const pathRef = useRef(path);
  const entriesRef = useRef<IndexEntry[] | null>(null);

  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // Drop selected ids that no longer exist (deleted remotely or folder changed).
  useEffect(() => {
    if (!entries) return;
    setSelectedIds((current) => {
      if (current.size === 0) return current;
      const available = new Set(entries.map((entry) => entry.id));
      const next = new Set(Array.from(current).filter((id) => available.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [entries]);

  const segments = useMemo(() => path.split(ROOT).filter(Boolean), [path]);
  const dirPath = useMemo(() => (segments.length ? ROOT + segments.join(ROOT) : ROOT), [segments]);
  const itemPath = useCallback(
    (name: string) => (dirPath === ROOT ? `${ROOT}${name}` : `${dirPath}${ROOT}${name}`),
    [dirPath],
  );

  const load = useCallback(
    async (target: string, options?: { silent?: boolean }) => {
      if (!api) return;
      // Every request gets a sequence id: only the newest response may update
      // the listing, so a slow reply for a folder the user already left can
      // never overwrite the current one.
      const requestId = requestSequence.next();
      const silent = options?.silent === true;
      if (!silent) {
        setLoading(true);
        setListError(null);
      }
      try {
        const list = await api.drive.list(target);
        if (!requestSequence.isLatest(requestId)) return;
        setEntries(list);
        if (silent) setListError(null);
      } catch (error) {
        if (!requestSequence.isLatest(requestId)) return;
        if (silent && entriesRef.current !== null) {
          // Background refresh failed: keep the last good listing on screen.
          return;
        }
        setEntries(null);
        setListError(errorMessage(error));
      } finally {
        if (requestSequence.isLatest(requestId)) setLoading(false);
      }
    },
    [api, errorMessage, requestSequence],
  );

  useEffect(() => {
    void load(path);
  }, [load, path]);

  // Live refresh: the backend broadcasts drive/space for Explorer writes,
  // transfer completion and multi-PC index merges. Bursts are coalesced (300 ms)
  // and the current folder is reloaded silently, so counts, totals and used
  // space update without a skeleton flicker. Window focus also refreshes.
  useEffect(() => {
    if (!api) return;
    const live = createLiveRefresh(() => {
      void load(pathRef.current, { silent: true });
      void refreshDrive();
    });
    const schedule = () => live.schedule();
    const offDrive = api.on('drive', schedule);
    const offSpace = api.on('space', schedule);
    const onFocus = () => live.schedule();
    window.addEventListener('focus', onFocus);
    return () => {
      offDrive();
      offSpace();
      window.removeEventListener('focus', onFocus);
      live.cancel();
    };
  }, [api, load, refreshDrive]);

  useEscape(() => setPanelOpen(false), panelOpen && !confirmUnmount);

  // On narrow windows the details panel is an overlay drawer: keep it closed
  // unless the user explicitly opens it.
  const wideLayout = useMediaQuery('(min-width: 1241px)');
  useEffect(() => {
    if (!wideLayout) setPanelOpen(false);
  }, [wideLayout]);

  const folders = useMemo(() => (entries ?? []).filter((entry) => entry.type === 'folder'), [entries]);
  const files = useMemo(() => (entries ?? []).filter((entry) => entry.type === 'file'), [entries]);
  const selected = useMemo(
    () => (entries ?? []).find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );
  const selectedEntries = useMemo(
    () => (entries ?? []).filter((entry) => selectedIds.has(entry.id)),
    [entries, selectedIds],
  );
  const selectedCount = selectedEntries.length;
  const allSelected = Boolean(entries && entries.length > 0 && selectedCount === entries.length);
  const deleteSize = (deleteTargets ?? []).reduce(
    (sum, entry) => sum + (entry.type === 'file' ? entry.size : 0),
    0,
  );
  const deleteCount = deleteTargets?.length ?? 0;
  const deleteTarget = deleteTargets?.[0] ?? null;
  const lastUpdated = useMemo(() => {
    if (!entries || entries.length === 0) return null;
    return entries.reduce((max, entry) => Math.max(max, entry.mtime), 0);
  }, [entries]);

  const mounted = Boolean(drive?.mounted);
  const letter = (drive?.letter ?? settings.driveLetter).toUpperCase();
  const usedBytes = space?.usedBytes ?? 0;
  const warnBytes = space?.warnBytes ?? settings.spaceWarnBytes;
  const overReminder = isSpaceOverReminder(usedBytes, warnBytes);
  const spaceSummary = formatSpaceSummary(space?.usedBytes, space?.limitBytes, lang, t);

  const refresh = () => {
    void load(pathRef.current, { silent: true });
    void refreshDrive();
  };

  const openFolder = (name: string) => {
    setPath(itemPath(name));
    setSelectedId(null);
    setSelectedIds(new Set());
  };

  const goToSegment = (index: number) => {
    setPath(index < 0 ? ROOT : ROOT + segments.slice(0, index + 1).join(ROOT));
    setSelectedId(null);
    setSelectedIds(new Set());
  };

  const selectEntry = (entry: IndexEntry) => {
    setSelectedId(entry.id);
    setPanelOpen(true);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((current) => {
      if (!entries || entries.length === 0) return current;
      if (entries.every((entry) => current.has(entry.id))) return new Set();
      return new Set(entries.map((entry) => entry.id));
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const requestDelete = (targets: IndexEntry[]) => {
    if (targets.length === 0) return;
    setDeleteTargets(targets);
  };

  const performDelete = async () => {
    if (!api || !deleteTargets || deleteTargets.length === 0) return;
    const targets = deleteTargets;
    const paths = targets.map((entry) => itemPath(entry.name));
    setDeleting(true);
    try {
      const result = await driveRemove(api, paths);
      setSelectedIds((current) => {
        const next = new Set(current);
        for (const entry of targets) next.delete(entry.id);
        return next;
      });
      if (selectedId && targets.some((entry) => entry.id === selectedId)) setSelectedId(null);
      await Promise.allSettled([load(pathRef.current, { silent: true }), refreshDrive()]);
      await refreshDeletion();
      setDeleteTargets(null);
      if (result.pending > 0) {
        toast('warning', t('drive.delete.pendingToast', { removed: result.removed, pending: result.pending }));
      } else {
        toast('success', t('drive.delete.successToast', { count: result.removed || targets.length }));
      }
    } catch (error) {
      toast('error', t('error.op.delete'), errorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  const doMount = async () => {
    if (!api) return;
    setBusy('mount');
    const status = await run(api.drive.mount(), t('error.op.mount'));
    setBusy(null);
    if (status) {
      toast('success', t('drive.mountedToast', { letter: status.letter ?? letter }));
      await refreshDrive();
      void load(pathRef.current, { silent: true });
    }
  };

  const doUnmount = async () => {
    if (!api) return;
    setConfirmUnmount(false);
    setBusy('unmount');
    const status = await run(api.drive.unmount(), t('error.op.unmount'));
    setBusy(null);
    if (status) {
      toast('success', t('drive.unmountedToast'));
      await refreshDrive();
      void load(pathRef.current, { silent: true });
    }
  };

  const clickMount = () => {
    if (mounted) setConfirmUnmount(true);
    else void doMount();
  };

  const openExplorer = () => {
    if (!api) return;
    void run(api.drive.openExplorer(), t('error.op.openExplorer'));
    toast('info', t('drive.openExplorerToast'));
  };

  const reveal = (entry: IndexEntry) => {
    if (!api) return;
    const full = itemPath(entry.name);
    void run(api.drive.reveal(full), t('error.op.reveal'));
    toast('info', t('drive.revealToast', { path: full }));
  };

  const installDriver = async () => {
    if (!api) return;
    setInstallingDriver(true);
    const result = await run(api.drive.installDriver(), t('error.op.installDriver'));
    setInstallingDriver(false);
    if (!result) return;
    switch (result.result) {
      case 'already_installed':
        toast('success', t('drive.driverAlreadyInstalled'));
        break;
      case 'started':
        toast('info', t('drive.driverStarted'));
        break;
      case 'declined':
        toast('warning', t('drive.driverDeclined'));
        break;
      default:
        toast('error', t('drive.driverFailed'));
    }
    await refreshDrive();
    void load(pathRef.current, { silent: true });
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, entry: IndexEntry) => {
    // Let the row checkbox handle its own Space/Enter activation.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectEntry(entry);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const rows = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLTableRowElement>('tr[data-entry]') ?? []);
      const index = rows.indexOf(event.currentTarget);
      const next = event.key === 'ArrowDown' ? rows[index + 1] : rows[index - 1];
      next?.focus();
    }
  };

  const driverMissing = drive !== null && !drive.driverInstalled;
  const driverVersion = drive?.driverVersion;

  return (
    <div className="page page--split">
      <div className="page__scroll">
        <PageHeader
          title={t('drive.title')}
          subtitle={t('drive.subtitle')}
          actions={
            <>
              <IconButton
                icon="refresh"
                label={t('drive.refreshAria')}
                tip={t('common.refresh')}
                onClick={refresh}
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

        {driverMissing ? (
          <section className="card notice-card notice-card--danger" role="alert">
            <span className="notice-card__icon">
              <Icon name="alertTriangle" size={22} />
            </span>
            <div className="notice-card__body">
              <h2 className="notice-card__title">{t('drive.driverMissingTitle')}</h2>
              <p className="notice-card__text">{t('drive.driverMissingBody')}</p>
              <p className="notice-card__hint">{t('drive.driverExplanation')}</p>
            </div>
            <div className="notice-card__actions">
              <Button
                variant="primary"
                icon="download"
                loading={installingDriver}
                onClick={() => void installDriver()}
              >
                {installingDriver ? t('drive.driverInstalling') : t('drive.driverInstall')}
              </Button>
            </div>
          </section>
        ) : null}

        <section className="card drive-hero" aria-label={t('drive.heroTitle')}>
          <div className="drive-hero__identity">
            <div className="drive-plate" aria-hidden="true">
              <span className="drive-plate__letter">{letter}</span>
              <span className="drive-plate__colon">:</span>
              <span className="drive-plate__shine" />
            </div>
            <div className="drive-hero__text">
              <div className="drive-hero__titleline">
                <h2 className="drive-hero__title">{t('drive.heroTitle')}</h2>
                <Chip tone={mounted ? 'ok' : 'muted'} dot>
                  {mounted ? t('drive.mounted') : t('drive.unmounted')}
                </Chip>
                {space?.premium ? (
                  <Chip tone="accent" icon="star" className="chip--tiny">
                    {t('sidebar.plan.premium')}
                  </Chip>
                ) : null}
              </div>
              <p className="drive-hero__subtitle">{t('drive.heroSubtitle')}</p>
              <div className="drive-hero__pathline">
                <span className="drive-hero__path mono">
                  {mounted ? `${letter}:${ROOT}` : t('drive.unmounted')}
                </span>
                {driverVersion ? (
                  <span className="drive-hero__driver">WinFsp {driverVersion}</span>
                ) : null}
              </div>
              <div className="drive-hero__actions">
                <Button
                  variant={mounted ? 'secondary' : 'primary'}
                  icon={mounted ? 'pause' : 'bolt'}
                  loading={busy !== null}
                  onClick={clickMount}
                >
                  {busy === 'mount'
                    ? t('drive.mounting')
                    : busy === 'unmount'
                      ? t('drive.unmounting')
                      : mounted
                        ? t('drive.unmount')
                        : t('drive.mount')}
                </Button>
                <Button variant="ghost" icon="folderOpen" onClick={openExplorer} disabled={!mounted}>
                  {t('drive.openExplorer')}
                </Button>
              </div>
            </div>
          </div>

          <div className="drive-hero__space">
            <div className="space__head">
              <span className="eyebrow">{t('space.used')}</span>
              <Chip tone="accent">{`∞ ${spaceSummary.capacity}`}</Chip>
            </div>
            <div className="space__value">
              <span className="space__used">{spaceSummary.used}</span>
              <span className="space__limit">{t('space.usedSuffix')}</span>
            </div>
            <p className="space__unlimited">
              <Icon name="cloud" size={13} />
              <span>{t('space.unlimitedHint')}</span>
            </p>
            <p className={cx('space__reminder', overReminder && 'is-active')}>
              <Icon name="alertTriangle" size={12} />
              <span>{formatSpaceReminder(warnBytes, lang, t)}</span>
            </p>
          </div>
        </section>

        <div className="stat-grid">
          <StatTile icon="file" label={t('drive.statFiles')} value={formatNumber(space?.fileCount ?? 0, lang)} />
          <StatTile
            icon="folder"
            label={t('drive.statFolders')}
            value={formatNumber(space?.folderCount ?? 0, lang)}
          />
          <StatTile
            icon="database"
            label={t('drive.statTotalSize')}
            value={formatBytes(usedBytes, lang)}
          />
          <StatTile
            icon="clock"
            label={t('drive.statLastUpdate')}
            value={lastUpdated ? formatDate(lastUpdated, lang) : t('common.notAvailable')}
            tone="ok"
          />
        </div>

        {!mounted && drive ? (
          <section className="card notice-card notice-card--info">
            <span className="notice-card__icon">
              <Icon name="drive" size={20} />
            </span>
            <div className="notice-card__body">
              <h2 className="notice-card__title">{t('drive.unmountedNoticeTitle')}</h2>
              <p className="notice-card__text">{t('drive.unmountedNoticeBody')}</p>
            </div>
            <div className="notice-card__actions">
              <Button variant="primary" icon="bolt" onClick={() => void doMount()} loading={busy === 'mount'}>
                {t('drive.mount')}
              </Button>
            </div>
          </section>
        ) : null}

        <section className="card content-card" aria-label={t('drive.filesTitle')}>
          <header className="content-card__head">
            <nav className="breadcrumb" aria-label={t('drive.breadcrumbAria')}>
              <button
                type="button"
                className={cx('breadcrumb__item', segments.length === 0 && 'is-current')}
                aria-label={t('drive.breadcrumbRootAria')}
                onClick={() => goToSegment(-1)}
              >
                <Icon name="drive" size={14} />
                {t('drive.breadcrumbRoot')}
              </button>
              {segments.map((segment, index) => (
                <span className="breadcrumb__segment" key={`${segment}-${index}`}>
                  <Icon name="chevronRight" size={13} className="breadcrumb__sep" />
                  <button
                    type="button"
                    className={cx('breadcrumb__item', index === segments.length - 1 && 'is-current')}
                    onClick={() => goToSegment(index)}
                  >
                    {segment}
                  </button>
                </span>
              ))}
            </nav>
            <span className="content-card__count">
              {loading
                ? t('common.loading')
                : t('drive.summary', {
                    files: formatNumber(files.length, lang),
                    folders: formatNumber(folders.length, lang),
                  })}
            </span>
          </header>

          {selectedCount > 0 ? (
            <div className="selection-bar" role="toolbar" aria-label={t('drive.selection.toolbarAria')}>
              <span className="selection-bar__count">
                <Icon name="checkCircle" size={15} />
                {t('drive.selection.count', { count: selectedCount })}
              </span>
              <div className="selection-bar__actions">
                <Button
                  variant="danger"
                  size="sm"
                  icon="trash"
                  onClick={() => requestDelete(selectedEntries)}
                >
                  {t('drive.selection.delete', { count: selectedCount })}
                </Button>
                <Button variant="ghost" size="sm" icon="close" onClick={clearSelection}>
                  {t('drive.selection.clear')}
                </Button>
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="drive-loading" aria-busy="true" aria-label={t('drive.loading')}>
              <div className="folder-grid">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div className="folder-card folder-card--skeleton" key={index}>
                    <Skeleton className="skeleton--icon" />
                    <Skeleton className="skeleton--line" />
                  </div>
                ))}
              </div>
              <div className="table-skeleton">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div className="table-skeleton__row" key={index}>
                    <Skeleton className="skeleton--line skeleton--wide" />
                    <Skeleton className="skeleton--line skeleton--narrow" />
                    <Skeleton className="skeleton--line skeleton--narrow" />
                  </div>
                ))}
              </div>
            </div>
          ) : listError ? (
            <ErrorState
              title={t('drive.errorTitle')}
              hint={listError}
              action={
                <Button variant="secondary" icon="refresh" onClick={() => void load(path)}>
                  {t('drive.retry')}
                </Button>
              }
            />
          ) : entries && entries.length > 0 ? (
            <>
              {folders.length > 0 ? (
                <div className="folder-grid">
                  {folders.map((folder) => {
                    const checked = selectedIds.has(folder.id);
                    return (
                      <div key={folder.id} className={cx('folder-card-wrap', checked && 'is-checked')}>
                        <button
                          type="button"
                          className={cx(
                            'folder-card',
                            (selectedId === folder.id || checked) && 'is-selected',
                          )}
                          aria-label={t('drive.folderAria', { name: folder.name })}
                          onClick={() => selectEntry(folder)}
                          onDoubleClick={() => openFolder(folder.name)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              openFolder(folder.name);
                            }
                          }}
                        >
                          <span className={cx('kind-icon', 'kind-icon--folder')}>
                            <Icon name={folder.status === 'uploading' ? 'upload' : 'folder'} size={20} />
                          </span>
                          <span className="folder-card__name" title={folder.name}>
                            {folder.name}
                          </span>
                          <span className="folder-card__meta">{formatDate(folder.mtime, lang)}</span>
                        </button>
                        <span className="folder-card__tools">
                          <Checkbox
                            checked={checked}
                            onChange={() => toggleSelect(folder.id)}
                            label={t('drive.selectAria', { name: folder.name })}
                          />
                          <ActionMenu
                            label={t('drive.action.menuAria', { name: folder.name })}
                            items={[
                              {
                                id: 'delete',
                                label: t('drive.action.delete'),
                                icon: 'trash',
                                danger: true,
                                onSelect: () => requestDelete([folder]),
                              },
                            ]}
                          />
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {files.length > 0 ? (
                <div className="table-wrap">
                  <table className="data-table files-table">
                    <caption className="sr-only">{t('drive.filesTitle')}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="is-check">
                          <Checkbox
                            checked={allSelected}
                            onChange={toggleSelectAll}
                            label={t('drive.selectAll')}
                          />
                        </th>
                        <th scope="col">{t('drive.table.name')}</th>
                        <th scope="col" className="is-numeric">
                          {t('drive.table.size')}
                        </th>
                        <th scope="col">{t('drive.table.modified')}</th>
                        <th scope="col" className="is-numeric">
                          {t('drive.table.chunks')}
                        </th>
                        <th scope="col">{t('drive.table.status')}</th>
                        <th scope="col" className="is-actions">
                          {t('common.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {files.map((entry) => {
                        const status = statusMeta(entry.status, t);
                        const encrypted = entry.encrypted || settings.encryptionEnabled;
                        const checked = selectedIds.has(entry.id);
                        return (
                          <tr
                            key={entry.id}
                            data-entry
                            tabIndex={0}
                            aria-label={t('drive.fileAria', { name: entry.name })}
                            className={cx('file-row', (selectedId === entry.id || checked) && 'is-selected')}
                            onClick={() => selectEntry(entry)}
                            onDoubleClick={() => selectEntry(entry)}
                            onKeyDown={(event) => onRowKeyDown(event, entry)}
                          >
                            <td className="is-check">
                              <span onClick={(event) => event.stopPropagation()}>
                                <Checkbox
                                  checked={checked}
                                  onChange={() => toggleSelect(entry.id)}
                                  label={t('drive.selectAria', { name: entry.name })}
                                />
                              </span>
                            </td>
                            <td>
                              <span className="file-cell">
                                <span className={cx('kind-icon', `kind-icon--${entry.kind}`)}>
                                  <Icon name={kindIcon(entry.kind)} size={17} />
                                </span>
                                <span className="file-cell__name" title={entry.name}>
                                  {entry.name}
                                </span>
                                {encrypted ? (
                                  <Icon name="lock" size={12} className="file-cell__lock" />
                                ) : null}
                              </span>
                            </td>
                            <td className="is-numeric">{formatBytes(entry.size, lang)}</td>
                            <td className="is-muted">{formatDate(entry.mtime, lang)}</td>
                            <td className="is-numeric">{formatNumber(entry.chunks, lang)}</td>
                            <td>
                              <Chip tone={status.tone}>{status.label}</Chip>
                            </td>
                            <td className="is-actions">
                              <ActionMenu
                                label={t('drive.action.menuAria', { name: entry.name })}
                                items={[
                                  {
                                    id: 'delete',
                                    label: t('drive.action.delete'),
                                    icon: 'trash',
                                    danger: true,
                                    onSelect: () => requestDelete([entry]),
                                  },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState
              icon={segments.length === 0 ? 'drive' : 'folderOpen'}
              title={segments.length === 0 ? t('drive.emptyRootTitle') : t('drive.emptyTitle')}
              hint={segments.length === 0 ? t('drive.emptyRootHint') : t('drive.emptyHint')}
              action={
                <Button variant="secondary" icon="refresh" onClick={refresh}>
                  {t('common.refresh')}
                </Button>
              }
            />
          )}
        </section>
      </div>

      <DetailPanel
        open={panelOpen}
        title={t('drive.panelTitle')}
        icon="file"
        closeLabel={t('drive.panelCloseAria')}
        onClose={() => setPanelOpen(false)}
      >
        {selected ? (
          <DriveDetails
            entry={selected}
            basePath={dirPath}
            onOpenFolder={(name) => {
              openFolder(name);
            }}
            onOpenFile={(entry) => reveal(entry)}
            onReveal={reveal}
            onDelete={(entry) => requestDelete([entry])}
            onClose={() => setPanelOpen(false)}
          />
        ) : (
          <div className="panel-empty-stack">
            <PanelEmpty icon="folderOpen" title={t('drive.panelEmptyTitle')} hint={t('drive.panelEmptyBody')} />
            <div className="panel-quick">
              <Button variant="secondary" icon="folderOpen" block onClick={openExplorer}>
                {t('drive.openExplorer')}
              </Button>
              <Button variant="ghost" icon="refresh" block onClick={refresh}>
                {t('common.refresh')}
              </Button>
            </div>
          </div>
        )}
      </DetailPanel>

      <Modal
        open={confirmUnmount}
        title={t('drive.mountConfirmTitle')}
        description={t('drive.mountConfirmBody', { letter })}
        onClose={() => setConfirmUnmount(false)}
        tone="danger"
        width={440}
        footer={
          <>
            <Button onClick={() => setConfirmUnmount(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" icon="pause" onClick={() => void doUnmount()}>
              {t('drive.mountConfirmAction')}
            </Button>
          </>
        }
      >
        <p className="modal__hint">
          <Icon name="alertTriangle" size={16} />
          {t('dialog.dangerHint')}
        </p>
      </Modal>

      <DeleteConfirmDialog
        open={deleteCount > 0}
        title={t('drive.delete.title')}
        target={
          deleteCount > 1
            ? t('drive.delete.targetMany', { count: deleteCount, size: formatBytes(deleteSize, lang) })
            : t('drive.delete.target', {
                name: deleteTarget?.name ?? t('common.unknown'),
                size: formatBytes(deleteTarget?.size ?? 0, lang),
              })
        }
        warning={deleteCount > 1 ? t('drive.delete.warningMany') : t('drive.delete.warning')}
        confirmLabel={t('drive.delete.confirm')}
        busy={deleting}
        onClose={() => {
          if (!deleting) setDeleteTargets(null);
        }}
        onConfirm={() => void performDelete()}
      />
    </div>
  );
}
