import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Check, Cog, Ellipsis, ExclamationMark, Moon, X, type LucideIcon } from 'lucide-react';
import { semanticState, type SemanticState } from './tokens';

const GLYPH: Record<SemanticState, LucideIcon> = {
  working: Cog,
  thinking: Ellipsis,
  waiting: ExclamationMark,
  error: X,
  done: Check,
  idle: Moon,
};

/** The glyph's share of the badge (the idle pill is only half as tall as the others) */
const GLYPH_SCALE: Record<SemanticState, number> = {
  working: 0.62,
  thinking: 0.66,
  waiting: 0.62,
  error: 0.58,
  done: 0.6,
  idle: 0.46,
};

function burst(points: number, outer: number, inner: number): string {
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    out.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return out.join(' ');
}

const SHAPE: Record<SemanticState, ReactNode> = {
  working: <circle cx="12" cy="12" r="9.5" />,
  thinking: (
    <path d="M7.4 19.4a4.7 4.7 0 0 1-1.1-9.2 6.1 6.1 0 0 1 11.7-1.5 5.3 5.3 0 0 1-.5 10.7Z" />
  ),
  waiting: <rect x="5" y="5" width="14" height="14" rx="3.4" transform="rotate(45 12 12)" />,
  error: (
    <polygon points="15.9,2.6 21.4,8.1 21.4,15.9 15.9,21.4 8.1,21.4 2.6,15.9 2.6,8.1 8.1,2.6" />
  ),
  done: <polygon points={burst(8, 11, 8.6)} />,
  idle: <rect x="1.5" y="6" width="21" height="12" rx="6" />,
};

export type BadgeSize = 'sm' | 'md' | 'lg';
const PX: Record<BadgeSize, number> = { sm: 16, md: 20, lg: 28 };

interface Props {
  visual: string;
  size?: BadgeSize;
}

export function StateBadge({ visual, size = 'sm' }: Props) {
  const state = semanticState(visual);
  const Glyph = GLYPH[state];
  const px = PX[size];
  const glyphPx = Math.round(px * GLYPH_SCALE[state]);
  return (
    <span className="state-badge" data-state={state} data-size={size} aria-hidden="true">
      <svg className="sbadge-shape" viewBox="0 0 24 24" focusable="false">
        {SHAPE[state]}
      </svg>
      <Glyph
        className="sbadge-glyph"
        size={glyphPx}
        strokeWidth={size === 'sm' ? 3 : 2.5}
        focusable="false"
      />
    </span>
  );
}

const cache = new Map<string, string>();

function parse(html: string): Element {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild as Element;
}

export function createStateBadge(visual: string, size: BadgeSize = 'sm'): HTMLElement {
  const key = `badge:${semanticState(visual)}:${size}`;
  let html = cache.get(key);
  if (html === undefined) {
    html = renderToStaticMarkup(<StateBadge visual={visual} size={size} />);
    cache.set(key, html);
  }
  return parse(html) as HTMLElement;
}

/** An icon as an element for plain-DOM code (buttons in bubbles) */
export function createIcon(Glyph: LucideIcon, px = 16, stroke = 2.25): SVGElement {
  const key = `icon:${Glyph.displayName ?? 'icon'}:${px}:${stroke}`;
  let html = cache.get(key);
  if (html === undefined) {
    html = renderToStaticMarkup(
      <Glyph size={px} strokeWidth={stroke} className="icon" aria-hidden="true" />,
    );
    cache.set(key, html);
  }
  return parse(html) as SVGElement;
}
