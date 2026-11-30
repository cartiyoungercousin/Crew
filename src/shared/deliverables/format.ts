// Small words for sizes and times in the Deliverables space. Pure.

export function sizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`;
}

export function agoText(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  const minute = 60_000;
  if (diff < minute) return 'just now';
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} min ago`;
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} h ago`;
  const days = Math.floor(diff / (24 * 60 * minute));
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const d = new Date(ts);
  const month = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ][d.getMonth()];
  return `${d.getDate()} ${month}`;
}

export function clockOf(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function engineChip(engine: string): string {
  switch (engine) {
    case 'claude-cli':
      return 'Claude';
    case 'codex-cli':
      return 'Codex';
    case 'gemini-cli': // older records, from before Gemini support was removed
      return 'Gemini';
    case 'mock':
      return 'Practice';
    case 'external':
      return 'Terminal';
    default:
      return engine;
  }
}

export function newText(count: number): string {
  return count === 1 ? 'A new deliverable' : `${count} new deliverables`;
}
