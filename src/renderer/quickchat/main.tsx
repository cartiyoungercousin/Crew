import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/theme';
import { installTheme, installTooltips } from '../shared/theme';
import { applyUiMode, fetchSettings, followUiMode } from '../shared/uiModeBoot';
import { QuickChat } from './QuickChat';
import './quickchat.css';

installTheme();
installTooltips();

// The bar wears the interface in use (the Professional tokens, or Crew's)
async function boot(): Promise<void> {
  applyUiMode(await fetchSettings());
  followUiMode();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QuickChat />
    </StrictMode>,
  );
}

void boot();
