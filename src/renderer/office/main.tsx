import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/theme';
import { installTheme } from '../shared/theme';
import { applyUiMode, fetchSettings, followUiMode } from '../shared/uiModeBoot';
import { blockStrayDrops } from './ui/handoffDnd';
import { stashForReload } from './ui/reloadState';
import './styles.css';

async function boot(): Promise<void> {
  const mode = applyUiMode(await fetchSettings()); // <html data-mode data-theme>, before the first paint
  installTheme(); // the user's motion preference -> <html data-reduced-motion>
  followUiMode(() => {
    stashForReload();
    // main reloads the window (a page may not navigate itself: see windows.ts); a plain browser
    // page can
    void window.crew.reloadWindow().catch(() => location.reload());
  });
  blockStrayDrops();
  const App = mode === 'pro' ? (await import('./pro/ProApp')).ProApp : (await import('./App')).App;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
