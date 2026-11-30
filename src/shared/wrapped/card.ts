import {
  agentTimeText,
  compactCount,
  dayText,
  exactCount,
  hourSpan,
  plural,
  rangeText,
  shortDate,
  weekdayShort,
} from './format';
import { midnightOfKey } from './periods';
import { PERIOD_LABEL, type WrappedPeriod, type WrappedStats } from './types';

export interface CardTile {
  id: string;
  value: string;
  label: string;
  note?: string;
}

export interface CardSplitPart {
  id: 'input' | 'output' | 'cached';
  label: string;
  value: string;
  /** 0 to 1 of the total */
  share: number;
}

export interface CardRank {
  name: string;
  color: string;
  frame: boolean;
}

export interface CardModel {
  period: WrappedPeriod;
  periodLabel: string;
  rangeLabel: string;
  scope: string | null;
  rank: CardRank | null;
  // Which of the ten cards it is drawn on (shared/wrapped/cards.ts), 0 the first.
  card: number;
  hero: { kind: 'tokens' | 'turns'; value: string; label: string; note: string | null };
  split: CardSplitPart[] | null;
  topAgent: {
    agentId: string;
    name: string;
    terminal: boolean;
    initial: string;
    /** "47 turns · 8.2M tokens" */
    caption: string;
  } | null;
  activity: {
    bars: { turns: number; future: boolean }[];
    max: number;
    firstLabel: string;
    lastLabel: string;
    caption: string;
  } | null;
  tiles: CardTile[];
  // Smaller facts that did not fit a tile: at most four.
  facts: CardTile[];
  summary: string;
}

export const MAX_TILES = 6;
export const MAX_FACTS = 5;

export interface CardOptions {
  now: number;
  roomName?: string | null;
  // leave the project's name off the card
  hideNames?: boolean;
  rank?: CardRank | null;
  card?: number;
}

export function cardModel(stats: WrappedStats, options: CardOptions): CardModel | null {
  if (stats.turns <= 0) return null;
  const tokens = stats.tokens;

  const hero: CardModel['hero'] = tokens
    ? {
        kind: 'tokens',
        value: compactCount(tokens.total),
        label: 'tokens spent',
        note:
          tokens.measured < tokens.turns
            ? `Counted from ${tokens.measured} of ${tokens.turns} turns`
            : null,
      }
    : {
        kind: 'turns',
        value: compactCount(stats.turns),
        label: plural(stats.turns, 'turn') + ' finished',
        note: 'No turn in this period recorded token usage',
      };

  let split: CardSplitPart[] | null = null;
  if (tokens && tokens.total > 0) {
    const parts: [CardSplitPart['id'], string, number][] = [
      ['input', 'input', tokens.input],
      ['output', 'output', tokens.output],
      ['cached', 'cached', tokens.cacheRead],
    ];
    split = parts
      .filter(([, , n]) => n > 0)
      .map(([id, label, n]) => ({
        id,
        label,
        value: compactCount(n),
        share: n / tokens.total,
      }));
    if (split.length === 0) split = null;
  }

  const top = stats.topAgent;
  const shownName = options.hideNames && top?.terminal ? 'Terminal session' : (top?.name ?? '');
  const topAgent: CardModel['topAgent'] = top
    ? {
        agentId: top.agentId,
        name: shownName,
        terminal: top.terminal,
        initial: Array.from(shownName.trim())[0]?.toLocaleUpperCase() ?? '?',
        caption: [
          `${compactCount(top.turns)} ${plural(top.turns, 'turn')}`,
          top.tokens !== null && top.tokens > 0 ? `${compactCount(top.tokens)} tokens` : null,
        ]
          .filter((s): s is string => s !== null)
          .join(' · '),
      }
    : null;

  // The daily bars need at least two days to say anything
  const bars = stats.activity.map((d) => ({ turns: d.turns, future: d.future }));
  const lived = stats.activity.filter((d) => !d.future);
  const activity: CardModel['activity'] =
    stats.activity.length >= 2 && stats.daysActive >= 2
      ? {
          bars,
          max: bars.reduce((m, b) => Math.max(m, b.turns), 0),
          firstLabel: labelOfDay(stats.activity[0]!.day, stats.period),
          lastLabel: labelOfDay(stats.activity[stats.activity.length - 1]!.day, stats.period),
          caption:
            stats.period === 'week' ? 'Turns per day' : `Turns per day, ${lived.length} days`,
        }
      : null;

  const candidates: CardTile[] = [];
  if (hero.kind === 'tokens') {
    candidates.push({
      id: 'turns',
      value: compactCount(stats.turns),
      label: plural(stats.turns, 'Turn') + ' finished',
    });
  }
  if (stats.agentMs >= 60_000) {
    candidates.push({ id: 'time', value: agentTimeText(stats.agentMs), label: 'Agent time' });
  }
  if (stats.files > 0) {
    candidates.push({
      id: 'files',
      value: compactCount(stats.files),
      label: plural(stats.files, 'File') + ' changed',
    });
  }
  if (stats.tests) {
    const t = stats.tests;
    candidates.push(
      t.failed === 0
        ? { id: 'tests', value: compactCount(t.runs), label: 'Test runs, all passed' }
        : {
            id: 'tests',
            value: compactCount(t.passed),
            label: 'Test runs passed',
            note: `of ${compactCount(t.runs)}`,
          },
    );
  }
  candidates.push({
    id: 'agents',
    value: compactCount(stats.agents),
    label:
      plural(stats.agents, 'Agent') +
      (stats.projects > 0 ? ` in ${stats.projects} ${plural(stats.projects, 'project')}` : ''),
  });
  if (stats.busiestDay) {
    candidates.push({
      id: 'day',
      value: dayText(stats.busiestDay.day),
      label: `Busiest day · ${compactCount(stats.busiestDay.turns)} ${plural(stats.busiestDay.turns, 'turn')}`,
    });
  }
  if (stats.approvals > 0) {
    candidates.push({
      id: 'approvals',
      value: compactCount(stats.approvals),
      label: plural(stats.approvals, 'Approval') + ' answered',
    });
  }
  if (stats.streakDays >= 2) {
    candidates.push({
      id: 'streak',
      value: `${stats.streakDays} days`,
      label: 'Longest streak',
    });
  }
  if (stats.busiestHour && stats.turns >= 4) {
    candidates.push({ id: 'hour', value: hourSpan(stats.busiestHour.hour), label: 'Busiest hour' });
  }
  if (stats.beans !== null && stats.beans > 0) {
    candidates.push({ id: 'beans', value: exactCount(stats.beans), label: 'Beans earned' });
  }
  if (stats.roomLevel !== null) {
    candidates.push({ id: 'level', value: `Level ${stats.roomLevel}`, label: 'Top room' });
  }
  if (stats.achievements !== null && stats.achievements > 0) {
    candidates.push({
      id: 'achievements',
      value: String(stats.achievements),
      label: 'Achievements',
    });
  }

  const tiles = candidates.slice(0, MAX_TILES);
  const facts = candidates.slice(MAX_TILES, MAX_TILES + MAX_FACTS);

  const periodLabel = PERIOD_LABEL[stats.period];
  const rangeLabel = rangeText(stats, options.now);
  const scope = options.hideNames ? null : (options.roomName ?? null);
  const rank = options.rank ?? null;
  const summary = [
    `Crew Wrapped, ${periodLabel.toLowerCase()}${scope ? ` in ${scope}` : ''} (${rangeLabel}):`,
    `${hero.value} ${hero.label}.`,
    tiles.map((t) => `${t.label}: ${t.value}${t.note ? ` ${t.note}` : ''}`).join('. ') + '.',
    facts.length > 0 ? `Also: ${facts.map((f) => `${f.label}: ${f.value}`).join('. ')}.` : '',
    rank ? `Rank: ${rank.name}.` : '',
  ]
    .filter((s) => s !== '')
    .join(' ');

  return {
    period: stats.period,
    periodLabel,
    rangeLabel,
    scope,
    rank,
    card: options.card ?? 0,
    hero,
    split,
    topAgent,
    activity,
    tiles,
    facts,
    summary,
  };
}

// The label under the end of the bars: "Mon" for a week, "18 Nov" for longer spans.
function labelOfDay(key: string, period: WrappedPeriod): string {
  const at = midnightOfKey(key);
  if (!Number.isFinite(at)) return key;
  return period === 'week' ? weekdayShort(at) : shortDate(at);
}
