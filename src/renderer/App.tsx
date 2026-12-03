// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Renderer root: boot screen, authentication gate and the application shell
 * with titlebar, sidebar, routed page, status bar, toasts and dialogs.
 */
import { useEffect } from 'react';
import { useApp } from './state/AppState';
import { ROUTES, useHashRoute } from './lib/hooks';
import type { Route } from './lib/hooks';
import { SideraleMark } from './lib/icons';
import { Button, Spinner } from './components/ui';
import { Titlebar } from './components/Titlebar';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { ToastStack } from './components/Toasts';
import { ConfirmDialog } from './components/Modal';
import { Onboarding } from './components/Onboarding';
import { UnlockPrompt } from './components/UnlockPrompt';
import { Login } from './pages/Login';
import { DrivePage } from './pages/DrivePage';
import { TransfersPage } from './pages/TransfersPage';
import { SyncPage } from './pages/SyncPage';
import { SettingsPage } from './pages/SettingsPage';
import { LogsPage } from './pages/LogsPage';
import { AboutPage } from './pages/AboutPage';

function BootScreen({ label }: { label: string }) {
  const { t } = useApp();
  return (
    <div className="boot-screen">
      <div className="drag-strip" aria-hidden="true" />
      <div className="boot-screen__inner">
        <SideraleMark size={64} />
        <div className="boot-screen__text">
          <span className="boot-screen__name">{t('app.name')}</span>
          <Spinner size={18} label={label} />
        </div>
      </div>
    </div>
  );
}

function FatalScreen({ message }: { message: string }) {
  const { t } = useApp();
  return (
    <div className="fatal-screen">
      <div className="drag-strip" aria-hidden="true" />
      <div className="fatal-card">
        <SideraleMark size={56} />
        <h1 className="fatal-card__title">{t('error.title')}</h1>
        <p className="fatal-card__text">{t('error.generic')}</p>
        <pre className="fatal-card__detail">{message}</pre>
        <Button variant="primary" icon="refresh" onClick={() => window.location.reload()}>
          {t('common.retry')}
        </Button>
      </div>
    </div>
  );
}

function renderRoute(route: Route) {
  switch (route) {
    case 'transfers':
      return <TransfersPage />;
    case 'sync':
      return <SyncPage />;
    case 'settings':
      return <SettingsPage />;
    case 'logs':
      return <LogsPage />;
    case 'about':
      return <AboutPage />;
    default:
      return <DrivePage />;
  }
}

export function App() {
  const { ready, bootError, auth, motionReduced, onboarding, t } = useApp();
  const { route, navigate } = useHashRoute();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('reduce-motion', motionReduced);
    root.dataset.motion = motionReduced ? 'reduced' : 'full';
  }, [motionReduced]);

  // The window title must always be exactly the product name (no page prefix).
  useEffect(() => {
    document.title = t('app.name');
  }, [t]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const index = Number.parseInt(event.key, 10);
      if (!Number.isInteger(index) || index < 1 || index > ROUTES.length) return;
      event.preventDefault();
      const target = ROUTES[index - 1];
      if (target) navigate(target);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  if (!ready) return <BootScreen label={t('common.loading')} />;
  if (bootError) return <FatalScreen message={bootError} />;

  if (auth.phase !== 'online') {
    if (auth.phase === 'starting') return <BootScreen label={t('common.loading')} />;
    return (
      <div className="app app--login">
        <Login />
      </div>
    );
  }

  return (
    <div className="app">
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {t('a11y.skipToContent')}
      </a>
      <Titlebar route={route} />
      <div className="app__body">
        <Sidebar route={route} navigate={navigate} />
        <main className="app__main" id="main" tabIndex={-1} aria-label={t('a11y.mainContent')}>
          {renderRoute(route)}
        </main>
      </div>
      <StatusBar />
      <ToastStack />
      <ConfirmDialog />
      <UnlockPrompt />
      {onboarding && !onboarding.completed ? <Onboarding /> : null}
    </div>
  );
}
