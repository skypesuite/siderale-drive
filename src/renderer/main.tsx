// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppStateProvider } from './state/AppState';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/theme.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/pages.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root container missing');

createRoot(container).render(
  <ErrorBoundary>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </ErrorBoundary>,
);
