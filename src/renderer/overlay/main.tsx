import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/theme';
import { installTheme, installTooltips } from '../shared/theme';
import { Overlay } from './Overlay';
import './styles.css';

installTheme();
installTooltips();

const root = document.getElementById('root')!;
if (new URLSearchParams(location.search).has('gallery')) {
  // Developer tool: every pose and gesture on an opaque page (never used in desk mode)
  void import('./gallery').then((m) => m.startGallery(root));
} else {
  createRoot(root).render(
    <StrictMode>
      <Overlay />
    </StrictMode>,
  );
}
