// Number and text helpers for the Beans UI (pure

const MINUS = '−';

export function formatBeans(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  const abs = Math.abs(v);
  const sign = v < 0 ? MINUS : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 100_000) return `${sign}${Math.round(abs / 1000)}k`;
  return `${sign}${String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

export function signed(n: number): string {
  const v = Math.round(n);
  if (v > 0) return `+${formatBeans(v)}`;
  if (v < 0) return `${MINUS}${formatBeans(-v)}`;
  return '0';
}

export function capitalize(text: string): string {
  return text === '' ? text : text.charAt(0).toUpperCase() + text.slice(1);
}

export function ellipsize(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
