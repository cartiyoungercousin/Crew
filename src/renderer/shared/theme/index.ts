// Everything a window needs for the look: self-hosted fonts, tokens, base styles.
import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './tokens.css';
import './pro.tokens.css';
import './base.css';

export { installTheme, prefersReducedMotion } from './theme';
export { installTooltips, tip } from './TooltipHost';
export { Icon } from './Icon';
export { StateBadge, createStateBadge, createIcon } from './StateBadge';
