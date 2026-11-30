import type { VisualState } from '@shared/agent';

export const CSS_VARS: Readonly<Record<string, string>> = {
  '--c-app-bg': '#f3e6d3',
  '--c-panel': '#fff9f0',
  '--c-raised': '#ffffff',
  '--c-sunken': '#f6ecdd',
  '--c-border': '#e8d7bf',
  '--c-line-strong': '#dcc8ae',
  '--c-line-strong-hover': '#c9b093',
  '--c-control-edge': '#8f7a64',

  '--c-text': '#4a3b32',
  '--c-text-2': '#67554a',
  '--c-text-3': '#75635a',
  '--c-ink': '#4a3b32',
  '--c-white': '#ffffff',

  '--c-primary': '#f08a5d',
  '--c-primary-hover': '#ea8153',
  '--c-primary-edge': '#d9744a',
  '--c-primary-text': '#3f3029',
  '--c-secondary-edge': '#e0cdb2',
  '--c-allow': '#3db87a',
  '--c-allow-hover': '#4cc589',
  '--c-allow-edge': '#2c9a66',
  '--c-danger': '#ce363c',
  '--c-danger-hover': '#d43d43',
  '--c-danger-edge': '#a82a30',
  '--c-danger-text': '#ffffff',
  '--c-focus': '#3a78b8',
  '--c-selection': '#ffd9a8',

  '--st-working': '#3fa7d6',
  '--st-working-tint': '#ddf1fa',
  '--st-working-deep': '#1d6a8f',
  '--st-working-ink': '#ffffff',
  '--st-thinking': '#9b7ede',
  '--st-thinking-tint': '#ece5fa',
  '--st-thinking-deep': '#5f43b0',
  '--st-thinking-ink': '#ffffff',
  '--st-waiting': '#f5a623',
  '--st-waiting-tint': '#fff0cf',
  '--st-waiting-deep': '#8a5700',
  '--st-waiting-ink': '#4a3b32',
  '--st-error': '#e5484d',
  '--st-error-tint': '#fce0e1',
  '--st-error-deep': '#b02a30',
  '--st-error-ink': '#ffffff',
  '--st-done': '#3db87a',
  '--st-done-tint': '#dcf4e7',
  '--st-done-deep': '#1d7a4c',
  '--st-done-ink': '#4a3b32',
  '--st-idle': '#a8978a',
  '--st-idle-tint': '#f0e8dd',
  '--st-idle-deep': '#725f53',
  '--st-idle-ink': '#4a3b32',

  '--accent-coral': '#f28b82',
  '--accent-apricot': '#f6b26b',
  '--accent-butter': '#e8c547',
  '--accent-mint': '#7cc9a2',
  '--accent-sky': '#74b9e8',
  '--accent-periwinkle': '#8e9bea',
  '--accent-lilac': '#c19be0',
  '--accent-rose': '#ee8fb8',
  '--accent-fallback': '#a8978a',

  '--ch-1': '#3f7099',
  '--ch-2': '#b0791a',
  '--ch-3': '#7c68b8',
  '--ch-4': '#2f8f87',
  '--ch-5': '#b85f7c',
  '--ch-other': '#9c8b7e',
  '--ch-cache': '#7c8c9c',
  '--ch-ok': '#26906b',
  '--ch-warn': '#bd7a0e',
  '--ch-fail': '#c9502a',
  '--ch-stop': '#9c8b7e',
  '--ch-heat': '#3f7099',

  '--env-wood': '#d9a877',
  '--env-wood-dark': '#a9794f',
  '--env-floor': '#e3be94',
  '--env-wall': '#fbf1e1',
  '--env-pot': '#e0906a',
  '--env-leaf': '#8cc98a',
  '--env-leaf-dark': '#5fa873',
  '--env-rug': '#9cc7be',
  '--env-chair': '#8fa9c4',
  '--env-paper': '#fffdf6',
  '--env-sticky': '#ffe7a3',
  '--env-curtain': '#f6c9b8',

  '--sp-1': '4px',
  '--sp-2': '8px',
  '--sp-3': '12px',
  '--sp-4': '16px',
  '--sp-5': '24px',
  '--sp-6': '32px',
  '--sp-7': '48px',

  '--radius-sm': '6px',
  '--radius-md': '10px',
  '--radius-lg': '10px',
  '--radius-xl': '10px',
  '--radius-bubble': '14px',
  '--radius-pill': '999px',

  '--shadow-sm': '0 1px 2px rgba(92, 62, 35, 0.1)',
  '--shadow-md': '0 4px 12px rgba(92, 62, 35, 0.12), 0 1px 2px rgba(92, 62, 35, 0.08)',
  '--shadow-lg': '0 12px 32px rgba(92, 62, 35, 0.18), 0 2px 6px rgba(92, 62, 35, 0.08)',
  '--shadow-pressed': 'inset 0 2px 0 rgba(92, 62, 35, 0.12)',
  '--shadow-bubble': '0 6px 18px rgba(92, 62, 35, 0.14), 0 1px 2px rgba(92, 62, 35, 0.1)',
  '--float-mix': '96%',
  '--edge-light': 'inset 0 1px 0 rgba(255, 255, 255, 0.7)',
  '--shadow-float': '0 1px 2px rgba(92, 62, 35, 0.08), 0 8px 24px rgba(92, 62, 35, 0.14)',
  '--edge-size': '0px',
  '--edge-primary': '0 var(--edge-size) 0 var(--c-primary-edge)',
  '--edge-secondary': '0 var(--edge-size) 0 var(--c-secondary-edge)',
  '--edge-allow': '0 var(--edge-size) 0 var(--c-allow-edge)',
  '--edge-danger': '0 var(--edge-size) 0 var(--c-danger-edge)',
  '--edge-flat': '0 var(--edge-size) 0 var(--c-border)',
  '--edge-pressed-size': '0px',
  '--scrim': 'rgba(74, 59, 50, 0.38)',

  '--font-ui':
    "'Figtree Variable', Figtree, ui-sans-serif, 'Segoe UI Variable', 'Segoe UI', sans-serif",
  '--font-mono': "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Consolas, monospace",
  '--mono-scale': '0.92em',
  '--type-micro': '600 11px/14px var(--font-ui)',
  '--type-small': '500 12px/16px var(--font-ui)',
  '--type-field': '600 12px/16px var(--font-ui)',
  '--type-ui': '600 13px/18px var(--font-ui)',
  '--type-body': '400 14px/21px var(--font-ui)',
  '--type-title': '650 16px/22px var(--font-ui)',
  '--type-modal': '700 20px/26px var(--font-ui)',
  '--type-hero': '700 26px/32px var(--font-ui)',
  '--type-timer': '600 11px/14px var(--font-ui)',
  '--type-code': '500 12px/18px var(--font-mono)',
  '--tracking-micro': '0.01em',
  '--tracking-title': '-0.005em',
  '--tracking-modal': '-0.01em',
  '--tracking-hero': '-0.015em',

  '--icon-sm': '16px',
  '--icon-md': '20px',
  '--icon-lg': '28px',
  '--icon-stroke': '2.25',

  '--dur-press': '80ms',
  '--dur-fast': '120ms',
  '--dur-base': '180ms',
  '--dur-slow': '250ms',
  '--dur-character': '320ms',
  '--dur-camera': '600ms',
  '--dur-pulse': '1600ms',
  '--dur-loop': '1200ms',
  '--ease-enter': 'cubic-bezier(0.16, 1, 0.3, 1)',
  '--ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
  '--ease-overshoot': 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  '--ease-standard': 'cubic-bezier(0.4, 0, 0.2, 1)',
  '--lift': '-1px',
  '--press-scale': '0.97',

  '--h-compact': '28px',
  '--h-control': '32px',
  '--h-primary': '40px',
  '--pad-panel': '16px',
  '--pad-card': '12px',
  '--gap-group': '24px',
  '--gap-label': '6px',
  '--gap-toolbar': '8px',
  '--gap-message': '12px',
  '--measure': '68ch',
  '--border-hair': '1px',
  '--c-hairline': 'rgba(232, 215, 191, 0.6)',
  '--border-bubble': '1px',

  '--hud-top': '8px',
  '--hud-height': '44px',
  '--chat-width': '380px',
  '--panel-width': '480px',
  '--modal-width': '480px',
  '--bubble-max-width': '260px',
  '--label-max-width': '260px',
  '--tail-size': '14px',
  '--border-w': '2px',
  '--leader-w': '1.5px',
  '--badge-size': '16px',
  '--avatar-size': '40px',

  '--z-labels': '0',
  '--z-hud': '10',
  '--z-panel': '20',
  '--z-modal': '40',
  '--z-menu': '50',
  '--z-tooltip': '60',
};

const num = (name: string): number => Number.parseFloat(CSS_VARS[name] ?? 'NaN');
const str = (name: string): string => {
  const value = CSS_VARS[name];
  if (value === undefined) throw new Error(`Unknown design token ${name}`);
  return value;
};

// Value of one token, e.g. `token('--c-primary')`. Throws on a typo so it is caught in tests.
export const token = str;

export const ACCENTS = {
  coral: str('--accent-coral'),
  apricot: str('--accent-apricot'),
  butter: str('--accent-butter'),
  mint: str('--accent-mint'),
  sky: str('--accent-sky'),
  periwinkle: str('--accent-periwinkle'),
  lilac: str('--accent-lilac'),
  rose: str('--accent-rose'),
} as const;
export const ACCENT_LIST: readonly string[] = Object.values(ACCENTS);

export const SEMANTIC_STATES = ['working', 'thinking', 'waiting', 'error', 'done', 'idle'] as const;
export type SemanticState = (typeof SEMANTIC_STATES)[number];

export interface StateColors {
  solid: string;
  tint: string;
  deep: string;
  ink: string;
}

export const STATE_COLORS: Readonly<Record<SemanticState, StateColors>> = Object.fromEntries(
  SEMANTIC_STATES.map((s) => [
    s,
    {
      solid: str(`--st-${s}`),
      tint: str(`--st-${s}-tint`),
      deep: str(`--st-${s}-deep`),
      ink: str(`--st-${s}-ink`),
    },
  ]),
) as Record<SemanticState, StateColors>;

export const SEMANTIC_OF: Readonly<Record<VisualState, SemanticState>> = {
  idle: 'idle',
  thinking: 'thinking',
  reading: 'working',
  editing: 'working',
  running: 'working',
  web: 'working',
  subagent: 'working',
  needs_approval: 'waiting',
  error: 'error',
  blocked: 'error',
  done: 'done',
};

export function semanticState(visual: string): SemanticState {
  return SEMANTIC_OF[visual as VisualState] ?? 'idle';
}

export const DURATIONS = {
  press: num('--dur-press'),
  fast: num('--dur-fast'),
  base: num('--dur-base'),
  slow: num('--dur-slow'),
  character: num('--dur-character'),
  camera: num('--dur-camera'),
} as const;

export const EASINGS = {
  enter: str('--ease-enter'),
  exit: str('--ease-exit'),
  overshoot: str('--ease-overshoot'),
  standard: str('--ease-standard'),
} as const;

export const SPACING = [1, 2, 3, 4, 5, 6, 7].map((n) => num(`--sp-${n}`));
export const ICON_STROKE = num('--icon-stroke');
export const ICON_SIZE = {
  sm: num('--icon-sm'),
  md: num('--icon-md'),
  lg: num('--icon-lg'),
} as const;
