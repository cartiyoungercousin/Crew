import { describe, expect, it } from 'vitest';
import { buildWrapped } from '@shared/wrapped/build';
import { cardModel } from '@shared/wrapped/card';
import type { WrappedInputs, WrappedTurnRow } from '@shared/wrapped/types';
import { CARD_SIZES, drawCard } from './cardRender';
import type { CardFormat, CardTheme } from './wrappedState';

// A recording stand-in for the 2D context
function recorder() {
  const texts: { text: string; x: number; y: number }[] = [];
  const numbersSeen: number[] = [];
  const gradient = { addColorStop: () => undefined };
  let font = '';
  const base: Record<string, unknown> = {
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    clip: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    clearRect: () => undefined,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: (s: string) => ({
      width: s.length * (Number(/(\d+)px/.exec(font)?.[1] ?? 10) * 0.55),
    }),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x, y });
      numbersSeen.push(x, y);
    },
  };
  for (const name of [
    'moveTo',
    'lineTo',
    'arcTo',
    'arc',
    'ellipse',
    'quadraticCurveTo',
    'fillRect',
    'strokeRect',
    'drawImage',
  ])
    base[name] = (...args: unknown[]) => {
      for (const a of args) if (typeof a === 'number') numbersSeen.push(a);
    };
  const ctx = new Proxy(base, {
    get: (target, key: string) => (key in target ? target[key] : undefined),
    set: (target, key: string, value) => {
      if (key === 'font') font = String(value);
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, numbersSeen };
}

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const NOW = at(25, 15);
let n = 0;
const row = (patch: Partial<WrappedTurnRow> = {}): WrappedTurnRow => ({
  agentId: 'scout',
  agentName: 'Scout',
  roomId: 'room-a',
  terminal: false,
  startedAt: at(24, 9),
  endedAt: at(24, 10),
  outcome: 'done',
  durationMs: 3_600_000,
  usage: { input: 1_000_000, output: 2_400_000, cacheRead: 9_000_000, cacheWrite: 0 },
  files: [`f${++n}.ts`],
  approvals: 1,
  testRuns: 2,
  failedTestRuns: 1,
  ...patch,
});

const model = (turns: WrappedTurnRow[], period: 'week' | 'month' | 'all' = 'week') => {
  const inputs: WrappedInputs = {
    turns,
    beansByDay: { '2026-11-24': 120 },
    achievementTimes: [at(24, 11)],
    roomLevels: { 'room-a': 4 },
    historyFull: false,
  };
  return cardModel(buildWrapped(inputs, period, { now: NOW }), { now: NOW })!;
};

const FACE = { image: null, color: '#f28b82', initial: 'S' };

function draw(m: ReturnType<typeof model>, format: CardFormat, theme: CardTheme) {
  const r = recorder();
  drawCard(r.ctx, { model: m, theme, format, face: FACE });
  return r;
}

describe('drawing the card', () => {
  it('has the two sizes of the spec', () => {
    expect(CARD_SIZES.landscape).toEqual({ width: 1200, height: 630 });
    expect(CARD_SIZES.portrait).toEqual({ width: 1080, height: 1350 });
  });

  it('puts the hero, the period, the top agent and every tile on the card', () => {
    const turns = [row(), row({ endedAt: at(23, 10) }), row({ agentId: 'pip', agentName: 'Pip' })];
    const m = model(turns);
    const said = draw(m, 'landscape', 'dark').texts.map((t) => t.text.trim());
    expect(said).toContain('37.2');
    expect(said).toContain('M');
    expect(said).toContain('tokens spent');
    expect(said).toContain(m.periodLabel);
    expect(said).toContain(m.rangeLabel);
    expect(said).toContain('Crew');
    expect(said).toContain('Top agent');
    expect(said).toContain('Scout');
    for (const t of m.tiles) {
      expect(said).toContain(t.value);
      expect(said).toContain(t.label);
    }
  });

  it('draws both looks and both shapes without placing anything at NaN or off the card', () => {
    const m = model([row(), row({ endedAt: at(23, 10) }), row({ endedAt: at(26, 10) })], 'month');
    for (const format of ['landscape', 'portrait'] as const) {
      for (const theme of ['dark', 'light'] as const) {
        const { numbersSeen, texts } = draw(m, format, theme);
        expect(
          numbersSeen.every((v) => Number.isFinite(v)),
          `${format} ${theme}`,
        ).toBe(true);
        const { width, height } = CARD_SIZES[format];
        for (const t of texts) {
          expect(t.x, t.text).toBeGreaterThanOrEqual(0);
          expect(t.x, t.text).toBeLessThanOrEqual(width);
          expect(t.y, t.text).toBeGreaterThan(0);
          expect(t.y, t.text).toBeLessThanOrEqual(height);
        }
        expect(texts.some((t) => /undefined|NaN|null/.test(t.text))).toBe(false);
      }
    }
  });

  it('a sparse card has no bars and no empty tiles', () => {
    const m = model([row({ files: [], testRuns: 0, failedTestRuns: 0, approvals: 0 })]);
    expect(m.activity).toBeNull();
    const { texts } = draw(m, 'landscape', 'light');
    expect(texts.some((t) => t.text === 'Turns per day')).toBe(false);
    expect(texts.some((t) => /^0\b/.test(t.text.trim()))).toBe(false);
  });

  it('a card with no token figures leads with the turns and says why', () => {
    const m = model([row({ usage: undefined, terminal: true, roomId: null })]);
    const said = draw(m, 'landscape', 'dark').texts.map((t) => t.text.trim());
    expect(said).toContain('turn finished');
    expect(said).toContain('No turn in this period recorded token usage');
    expect(said).not.toContain('tokens spent');
  });

  it('shows the initial when there is no portrait, and nothing from a name that is too long to fit', () => {
    const long = model([row({ agentName: 'An extraordinarily long agent name that cannot fit' })]);
    const said = draw(long, 'landscape', 'dark').texts.map((t) => t.text);
    expect(said).toContain('S');
    expect(said.some((t) => t.endsWith('…'))).toBe(true);
  });

  it('a big total is drawn compactly', () => {
    const m = model([
      row({ usage: { input: 0, output: 400_000_000, cacheRead: 12_000_000_000, cacheWrite: 0 } }),
    ]);
    const said = draw(m, 'landscape', 'dark').texts.map((t) => t.text.trim());
    expect(said).toContain('12.4');
    expect(said).toContain('B');
  });
});
