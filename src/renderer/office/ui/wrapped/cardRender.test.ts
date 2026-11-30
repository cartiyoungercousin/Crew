import { describe, expect, it } from 'vitest';
import { wrappedRank } from '@shared/home/ranks';
import { WRAPPED_CARDS } from '@shared/wrapped/cards';
import { buildWrapped } from '@shared/wrapped/build';
import { cardModel } from '@shared/wrapped/card';
import { SHARE_FORMAT_IDS } from '@shared/wrapped/formats';
import type { WrappedInputs, WrappedTurnRow } from '@shared/wrapped/types';
import { CARD_SIZES, drawCard, drawCardBack } from './cardRender';
import type { CardFormat, CardTheme } from './wrappedState';

// A recording stand-in for the 2D context
function recorder() {
  // x, y and size are in real pixels: the one uniform scale a layout is drawn through is applied
  // here
  const texts: { text: string; x: number; y: number; size: number }[] = [];
  const numbersSeen: number[] = [];
  const gradient = { addColorStop: () => undefined };
  let font = '';
  let k = 1;
  const base: Record<string, unknown> = {
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    clip: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    clearRect: () => undefined,
    setLineDash: () => undefined,
    translate: () => undefined,
    rotate: () => undefined,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: (s: string) => ({
      width: s.length * (Number(/(\d+)px/.exec(font)?.[1] ?? 10) * 0.55),
    }),
    scale: (sx: number) => {
      k = sx;
    },
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x: x * k, y: y * k, size: Number(/(\d+)px/.exec(font)?.[1] ?? 10) * k });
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

const model = (
  turns: WrappedTurnRow[],
  period: 'week' | 'month' | 'all' = 'week',
  card = 0,
  rank: ReturnType<typeof wrappedRank> = null,
) => {
  const inputs: WrappedInputs = {
    turns,
    beansByDay: { '2026-11-24': 120 },
    achievementTimes: [at(24, 11)],
    roomLevels: { 'room-a': 4 },
    historyFull: false,
  };
  return cardModel(buildWrapped(inputs, period, { now: NOW }), { now: NOW, card, rank })!;
};

const FACE = { image: null, color: '#f28b82', initial: 'S' };

function draw(m: ReturnType<typeof model>, format: CardFormat, theme: CardTheme) {
  const r = recorder();
  drawCard(r.ctx, { model: m, theme, format, face: FACE });
  return r;
}

describe('drawing the card', () => {
  it('has the five sizes of the spec, at native pixels', () => {
    expect(CARD_SIZES.story).toEqual({ width: 1080, height: 1920 });
    expect(CARD_SIZES.post).toEqual({ width: 1080, height: 1350 });
    expect(CARD_SIZES.x).toEqual({ width: 1600, height: 900 });
    expect(CARD_SIZES.linkedin).toEqual({ width: 1200, height: 627 });
    expect(CARD_SIZES.square).toEqual({ width: 1080, height: 1080 });
  });

  it('puts the hero, the period, the top agent and every tile on the card', () => {
    const turns = [row(), row({ endedAt: at(23, 10) }), row({ agentId: 'pip', agentName: 'Pip' })];
    const m = model(turns);
    const said = draw(m, 'x', 'dark').texts.map((t) => t.text.trim());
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
    for (const format of SHARE_FORMAT_IDS) {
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

  it('draws every card, front and back, each with the same words and the rank the owner really has', () => {
    const turns = [row(), row({ endedAt: at(23, 10) })];
    let words = '';
    WRAPPED_CARDS.forEach((c, card) => {
      // a card reached by tokens: the rank on it stays Cortado
      const m = model(turns, 'week', card, wrappedRank(6));
      for (const theme of ['dark', 'light'] as const)
        for (const paint of [drawCard, drawCardBack]) {
          const r = recorder();
          paint(r.ctx, { model: m, theme, format: 'x', face: FACE });
          expect(
            r.numbersSeen.every((v) => Number.isFinite(v)),
            c.id,
          ).toBe(true);
          const said = r.texts.map((t) => t.text.trim());
          expect(said, c.id).toContain('Cortado');
          if (paint === drawCard) {
            const now = JSON.stringify([...new Set(said)]);
            words ||= now;
            expect(now, c.id).toBe(words);
          }
        }
    });
  });

  it('keeps every word of the story card inside the safe zone (250 px clear at the top and the bottom)', () => {
    const rich = model(
      [row(), row({ endedAt: at(23, 10) }), row({ endedAt: at(26, 10) }), row({ agentId: 'pip' })],
      'month',
    );
    const sparse = model([row({ files: [], testRuns: 0, failedTestRuns: 0, approvals: 0 })]);
    const { height } = CARD_SIZES.story;
    for (const m of [rich, sparse]) {
      for (const theme of ['dark', 'light'] as const) {
        for (const t of draw(m, 'story', theme).texts) {
          expect(t.y - t.size * 0.78, `${t.text} top`).toBeGreaterThanOrEqual(250);
          expect(t.y + t.size * 0.22, `${t.text} bottom`).toBeLessThanOrEqual(height - 250);
        }
      }
    }
  });

  it('draws the Wallet preview scaled into its small canvas (the whole card, nothing outside it)', () => {
    const m = model([row(), row({ endedAt: at(23, 10) })]);
    const r = recorder();
    drawCard(r.ctx, { model: m, theme: 'light', format: 'x', face: FACE, previewWidth: 880 });
    expect(r.texts.length).toBeGreaterThan(10);
    for (const t of r.texts) {
      expect(t.x, t.text).toBeGreaterThanOrEqual(0);
      expect(t.x, t.text).toBeLessThanOrEqual(880);
      expect(t.y, t.text).toBeLessThanOrEqual(495);
    }
    // the hero is the same word as on the full card
    expect(r.texts.map((t) => t.text.trim())).toContain('tokens spent');
  });

  it('every format puts the same figures on the card', () => {
    const m = model([row(), row({ endedAt: at(23, 10) })]);
    for (const format of SHARE_FORMAT_IDS) {
      const said = draw(m, format, 'dark').texts.map((t) => t.text.trim());
      expect(said, format).toContain('tokens spent');
      expect(said, format).toContain('Top agent');
      expect(said, format).toContain('Crew');
    }
  });

  it('a sparse card has no bars and no empty tiles', () => {
    const m = model([row({ files: [], testRuns: 0, failedTestRuns: 0, approvals: 0 })]);
    expect(m.activity).toBeNull();
    const { texts } = draw(m, 'x', 'light');
    expect(texts.some((t) => t.text === 'Turns per day')).toBe(false);
    expect(texts.some((t) => /^0\b/.test(t.text.trim()))).toBe(false);
  });

  it('a card with no token figures leads with the turns and says why', () => {
    const m = model([row({ usage: undefined, terminal: true, roomId: null })]);
    const said = draw(m, 'x', 'dark').texts.map((t) => t.text.trim());
    expect(said).toContain('turn finished');
    expect(said).toContain('No turn in this period recorded token usage');
    expect(said).not.toContain('tokens spent');
  });

  it('shows the initial when there is no portrait, and nothing from a name that is too long to fit', () => {
    const long = model([row({ agentName: 'An extraordinarily long agent name that cannot fit' })]);
    const said = draw(long, 'x', 'dark').texts.map((t) => t.text);
    expect(said).toContain('S');
    expect(said.some((t) => t.endsWith('…'))).toBe(true);
  });

  it('trillions fit every size, front and back, and the T is the unit', () => {
    for (const total of [1e12, 2.5e12, 999.4e12]) {
      const m = model([
        row({
          usage: {
            input: total * 0.1,
            output: total * 0.02,
            cacheRead: total * 0.88,
            cacheWrite: 0,
          },
        }),
        row({ endedAt: at(23, 10), usage: { input: 0, output: 1, cacheRead: 0, cacheWrite: 0 } }),
      ]);
      expect(m.hero.value).toMatch(/^[\d.]{1,4}T$/);
      for (const format of SHARE_FORMAT_IDS)
        for (const paint of [drawCard, drawCardBack]) {
          const r = recorder();
          paint(r.ctx, { model: m, theme: 'dark', format, face: FACE });
          const { width, height } = CARD_SIZES[format];
          for (const t of r.texts) {
            expect(t.x, t.text).toBeLessThanOrEqual(width);
            expect(t.y, t.text).toBeLessThanOrEqual(height);
          }
          if (paint !== drawCard) continue;
          const digits = r.texts.find((t) => `${t.text}T` === m.hero.value)!;
          expect(r.texts.some((t) => t.text === 'T')).toBe(true);
          expect(digits.x + (digits.text.length + 1) * digits.size * 0.62, format).toBeLessThan(
            width,
          );
        }
    }
  });

  it('a big total is drawn compactly', () => {
    const m = model([
      row({ usage: { input: 0, output: 400_000_000, cacheRead: 12_000_000_000, cacheWrite: 0 } }),
    ]);
    const said = draw(m, 'x', 'dark').texts.map((t) => t.text.trim());
    expect(said).toContain('12.4');
    expect(said).toContain('B');
  });
});
