// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * About page: brand hero, version table, responsible-use warnings, license,
 * documentation shortcuts and the "no telemetry" statement.
 */
import { useApp } from '../state/AppState';
import { formatPlatform } from '../lib/format';
import { Icon, SideraleMark } from '../lib/icons';
import { Button, Chip, PageHeader, SectionCard } from '../components/ui';

export function AboutPage() {
  const { t, lang, api, info, settings, security, run } = useApp();
  const encryptionOn = Boolean(settings.encryptionEnabled || security?.encryptionEnabled);

  const openDocs = (kind: 'manual' | 'install' | 'security') => {
    if (!api) return;
    void run(api.app.openDocs(kind), t('about.docsOpenError'));
  };

  const openExternal = (kind: 'license' | 'thirdParty' | 'projectPage') => {
    if (!api) return;
    void run(api.app.openExternal(kind), t('error.op.openExternal'));
  };

  const openFolder = (kind: 'data' | 'logs') => {
    if (!api) return;
    void run(kind === 'data' ? api.app.openDataDir() : api.app.openLogDir(), t('settings.openFolderError'));
  };

  const versionRows: Array<{ label: string; value: string }> = [
    { label: t('about.versionTable.app'), value: info?.appVersion ?? t('common.notAvailable') },
    { label: t('about.versionTable.electron'), value: info?.electronVersion ?? t('common.notAvailable') },
    { label: t('about.versionTable.chrome'), value: info?.chromeVersion ?? t('common.notAvailable') },
    { label: t('about.versionTable.node'), value: info?.nodeVersion ?? t('common.notAvailable') },
    { label: t('about.versionTable.winfsp'), value: info?.winfspVersion ?? t('common.notAvailable') },
    { label: t('about.versionTable.rclone'), value: info?.rcloneVersion ?? t('common.notAvailable') },
    { label: t('about.versionTable.platform'), value: info ? formatPlatform(info.platform, lang) : t('common.notAvailable') },
    { label: t('about.versionTable.arch'), value: info?.arch ?? t('common.notAvailable') },
    {
      label: t('about.versionTable.mode'),
      value: info?.isPortable
        ? t('about.versionTable.portableYes')
        : t('about.versionTable.portableNo'),
    },
  ];

  const warningKeys = [
    'about.warning.personal',
    'about.warning.limits',
    'about.warning.capacity',
    'about.warning.unencrypted',
    'about.warning.copies',
    'about.warning.warranty',
    'about.warning.affiliation',
  ] as const;

  return (
    <div className="page page--scroll">
      <div className="page__scroll">
        <PageHeader title={t('about.title')} subtitle={t('about.subtitle')} />

        <section className="card about-hero">
          <div className="about-hero__starfield" aria-hidden="true">
            <span className="about-hero__glow" />
          </div>
          <div className="about-hero__brand">
            <SideraleMark size={78} />
            <div className="about-hero__text">
              <div className="about-hero__titleline">
                <h2 className="about-hero__title">{t('app.name')}</h2>
                <Chip tone="accent">{t('about.version', { version: info?.appVersion ?? '1.0.0' })}</Chip>
                {info?.testMode ? (
                  <Chip tone="warn" icon="alertTriangle">
                    {t('about.testMode')}
                  </Chip>
                ) : null}
                <Chip tone={encryptionOn ? 'ok' : 'muted'} icon={encryptionOn ? 'lock' : 'unlock'}>
                  {encryptionOn ? t('about.encryptionOn') : t('about.encryptionOff')}
                </Chip>
              </div>
              <p className="about-hero__tagline">{t('about.heroTagline')}</p>
              <p className="about-hero__made">{t('about.madeWith')}</p>
              <p className="about-hero__copyright">{t('about.licenseCopyright')}</p>
            </div>
          </div>
        </section>

        <div className="about-grid">
          <SectionCard title={t('about.versionsTitle')} className="about-versions">
            <dl className="about-versions__list">
              {versionRows.map((row) => (
                <div className="about-versions__row" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd className="mono">{row.value}</dd>
                </div>
              ))}
            </dl>
          </SectionCard>

          <section className="card about-warning" aria-label={t('about.warningTitle')}>
            <div className="about-warning__head">
              <span className="about-warning__icon">
                <Icon name="alertTriangle" size={22} />
              </span>
              <div>
                <h2 className="about-warning__title">{t('about.warningTitle')}</h2>
                <p className="about-warning__intro">{t('about.warningIntro')}</p>
              </div>
            </div>
            <ul className="about-warning__list">
              {warningKeys.map((key) => (
                <li key={key}>
                  <Icon name="chevronRight" size={13} />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <SectionCard title={t('about.systemTitle')} className="about-system">
          <p className="about-system__body">{t('about.systemBody')}</p>
          <div className="about-actions">
            <Button variant="secondary" size="sm" icon="scale" onClick={() => openExternal('thirdParty')}>
              {t('about.thirdPartyNotices')}
            </Button>
            <Button variant="ghost" size="sm" icon="shield" onClick={() => openDocs('security')}>
              {t('about.openSecurity')}
            </Button>
          </div>
        </SectionCard>

        <div className="about-grid about-grid--even">
          <SectionCard title={t('about.licenseTitle')} className="about-license">
            <div className="license-block">
              <span className="license-block__icon">
                <Icon name="scale" size={20} />
              </span>
              <div>
                <p className="license-block__line">{t('about.licenseCode')}</p>
                <p className="license-block__line license-block__line--strong">{t('about.licenseCopyright')}</p>
                <p className="license-block__line">{t('about.licenseBrand')}</p>
              </div>
            </div>
            <div className="about-actions">
              <Button variant="secondary" size="sm" icon="externalLink" onClick={() => openExternal('license')}>
                {t('about.licenseLink')}
              </Button>
              <Button variant="ghost" size="sm" icon="book" onClick={() => openExternal('thirdParty')}>
                {t('about.thirdParty')}
              </Button>
            </div>
          </SectionCard>

          <SectionCard title={t('about.docsTitle')} subtitle={t('about.docsHint')} className="about-docs">
            <div className="about-actions about-actions--column">
              <Button variant="secondary" icon="book" onClick={() => openDocs('manual')}>
                {t('about.openManual')}
              </Button>
              <Button variant="secondary" icon="download" onClick={() => openDocs('install')}>
                {t('about.openInstall')}
              </Button>
              <Button variant="secondary" icon="shield" onClick={() => openDocs('security')}>
                {t('about.openSecurity')}
              </Button>
            </div>
            <div className="about-actions">
              <Button variant="ghost" size="sm" icon="folderOpen" onClick={() => openFolder('data')}>
                {t('about.openDataDir')}
              </Button>
              <Button variant="ghost" size="sm" icon="folderOpen" onClick={() => openFolder('logs')}>
                {t('about.openLogDir')}
              </Button>
            </div>
          </SectionCard>
        </div>

        <section className="card telemetry-card" aria-label={t('about.telemetryTitle')}>
          <span className="telemetry-card__icon">
            <Icon name="shieldCheck" size={22} />
          </span>
          <div className="telemetry-card__text">
            <h2 className="telemetry-card__title">{t('about.telemetryTitle')}</h2>
            <p className="telemetry-card__body">{t('about.telemetryBody')}</p>
            <p className="telemetry-card__thanks">{t('about.thanks')}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
