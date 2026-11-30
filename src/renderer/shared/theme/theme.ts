// Applies the user's motion preference to the page. tokens.css reads `data-reduced-motion` on
// <html>

import type { ReducedMotion } from '@shared/settings';
import { settingsStore } from '../settingsStore';

function apply(mode: ReducedMotion): void {
  document.documentElement.dataset.reducedMotion = mode;
}

let installed = false;

export function installTheme(): void {
  if (installed) return;
  installed = true;
  apply(settingsStore.get('ui.reducedMotion'));
  settingsStore.subscribeChanges((settings) => apply(settings['ui.reducedMotion']));
  settingsStore.start();
}

export function prefersReducedMotion(): boolean {
  const mode = document.documentElement.dataset.reducedMotion;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// A duration token ("--dur-base") in milliseconds, as the page currently resolves it (1 under
// reduced motion).
export function cssDuration(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith('ms') ? value : raw.endsWith('s') ? value * 1000 : value;
}
