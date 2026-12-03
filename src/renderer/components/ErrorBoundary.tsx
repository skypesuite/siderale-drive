// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Renderer error boundary: keeps a crashed screen from blanking the window. */
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { resolveLanguage, translate } from '../i18n';
import { SideraleMark } from '../lib/icons';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error('Renderer crashed', error, info);
  }

  private reload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const lang = resolveLanguage('auto', navigator.language);
    const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
    return (
      <div className="fatal-screen">
        <div className="drag-strip" aria-hidden="true" />
        <div className="fatal-card">
          <SideraleMark size={56} />
          <h1 className="fatal-card__title">{t('error.title')}</h1>
          <p className="fatal-card__text">{t('error.generic')}</p>
          <pre className="fatal-card__detail">{error.message}</pre>
          <button type="button" className="btn btn--primary btn--md" onClick={this.reload}>
            <span className="btn__label">{t('common.retry')}</span>
          </button>
        </div>
      </div>
    );
  }
}
