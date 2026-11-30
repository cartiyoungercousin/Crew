// The command palette's list and its ranking (Ctrl+K, in both interfaces)

/** The groups, in the order an empty query shows them: where you can go first, then what you can do */
export const PALETTE_GROUPS = [
  'Go to',
  'Projects',
  'Agents',
  'Panels',
  'Actions',
  'Settings',
  'Interface',
] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

export interface PaletteEntry {
  id: string;
  label: string;
  group: PaletteGroup;
  /** A few words after the label ("Agents passing work along"). Searched too. */
  hint?: string;
  keywords?: string;
  kbd?: string;
  /** Marks the place the window is at now ("current"), shown at the right */
  current?: boolean;
}

const norm = (text: string): string => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

const tokensOf = (query: string): string[] => norm(query).split(/\s+/).filter(Boolean);

function wordStarts(text: string): string[] {
  return text.split(/[^a-z0-9]+/).filter(Boolean);
}

function tokenScore(token: string, entry: PaletteEntry): number {
  const label = norm(entry.label);
  if (label.startsWith(token)) return 6;
  if (wordStarts(label).some((w) => w.startsWith(token))) return 5;
  if (label.includes(token)) return 3;
  const hint = norm(entry.hint ?? '');
  if (wordStarts(hint).some((w) => w.startsWith(token))) return 2;
  const rest = `${hint} ${norm(entry.keywords ?? '')} ${norm(entry.group)}`;
  if (wordStarts(rest).some((w) => w.startsWith(token))) return 1.5;
  return rest.includes(token) ? 1 : 0;
}

export function rankEntries(
  entries: readonly PaletteEntry[],
  query: string,
  limit = 60,
): PaletteEntry[] {
  const tokens = tokensOf(query);
  if (tokens.length === 0) return entries.slice(0, limit);
  const scored: { entry: PaletteEntry; score: number; at: number }[] = [];
  entries.forEach((entry, at) => {
    let total = 0;
    for (const token of tokens) {
      const score = tokenScore(token, entry);
      if (score === 0) return;
      total += score;
    }
    // the place you are at is not what you came to find
    scored.push({ entry, score: entry.current ? total - 0.5 : total, at });
  });
  scored.sort((a, b) => b.score - a.score || a.at - b.at);
  return scored.slice(0, limit).map((s) => s.entry);
}

export function sortByGroup(entries: readonly PaletteEntry[]): PaletteEntry[] {
  const rank = new Map<string, number>(PALETTE_GROUPS.map((g, i) => [g, i]));
  return entries
    .map((entry, at) => ({ entry, at }))
    .sort((a, b) => rank.get(a.entry.group)! - rank.get(b.entry.group)! || a.at - b.at)
    .map((x) => x.entry);
}
