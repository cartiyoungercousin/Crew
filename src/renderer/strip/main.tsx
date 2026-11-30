import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/theme';
import { installTheme, installTooltips } from '../shared/theme';
import { applyUiMode, fetchSettings, followUiMode } from '../shared/uiModeBoot';
import { Strip } from './Strip';
import './strip.css';

// The status strip only exists in Professional mode (main makes the window then)
async function boot(): Promise<void> {
  applyUiMode(await fetchSettings());
  installTheme();
  installTooltips();
  followUiMode();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Strip />
    </StrictMode>,
  );
}

void boot();
