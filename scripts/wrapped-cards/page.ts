// The page of scripts/wrapped-cards/sheet.mjs

import '@fontsource-variable/figtree';
import { wrappedRank } from '@shared/home/ranks';
import { buildWrapped } from '@shared/wrapped/build';
import { cardModel } from '@shared/wrapped/card';
import type { ShareFormatId } from '@shared/wrapped/formats';
import type { WrappedTurnRow } from '@shared/wrapped/types';
import {
  CARD_SIZES,
  drawCard,
  drawCardBack,
} from '../../src/renderer/office/ui/wrapped/cardRender';
import { lightAt } from '../../src/renderer/office/ui/wrapped/cardSpin';
import { finishOf, lookOf } from '../../src/renderer/office/ui/wrapped/cardLooks';
import { CARD_RADIUS, REST_LIGHT } from '../../src/renderer/office/ui/wrapped/cardMetal';
import { loadCardMug } from '../../src/renderer/office/ui/wrapped/useCardMug';
import { materialFor } from '../../src/renderer/office/ui/wrapped/cardMaterial';

const at = (d: number, h: number): number => new Date(2026, 10, d, h).getTime();
const NOW = at(27, 15);
const TOKENS = [
  2.4e6, 14e6, 62e6, 180e6, 410e6, 980e6, 2.3e9, 6.8e9, 15.4e9, 38.2e9, 71.6e9, 164e9, 382e9, 746e9,
  1.62e12, 3.14e12,
];

function modelOf(card: number) {
  const turns: WrappedTurnRow[] = [];
  const names = ['Scout', 'Mika', 'Juno', 'Nova'];
  for (let d = 23; d <= 27; d++)
    for (let k = 0; k < 6 + ((d * 7) % 5) * 3; k++) {
      const i = (d + k * k) % 4;
      turns.push({
        agentId: names[i]!,
        agentName: names[i]!,
        roomId: k % 3 ? 'a' : 'b',
        terminal: false,
        startedAt: at(d, 9 + (k % 8)),
        endedAt: at(d, 9 + (k % 8)) + 1.4e6,
        outcome: 'done',
        durationMs: 1.4e6,
        usage: { input: 9, output: 3, cacheRead: 88, cacheWrite: 0 },
        files: [`f${d}${k}.ts`, `g${k}.ts`],
        approvals: 2,
        testRuns: 2,
        failedTestRuns: k % 5 ? 0 : 1,
      });
    }
  for (const t of turns) {
    const share = (TOKENS[card] ?? 128e6) / turns.length / 100;
    t.usage = { input: 9 * share, output: 3 * share, cacheRead: 88 * share, cacheWrite: 0 };
  }
  const stats = buildWrapped(
    {
      turns,
      beansByDay: { '2026-11-24': 720 },
      achievementTimes: [at(24, 11), at(25, 9)],
      roomLevels: { a: 4 },
      historyFull: false,
    },
    'week',
    { now: NOW },
  );
  return cardModel(stats, {
    now: NOW,
    rank: wrappedRank(card < 10 ? card : card < 16 ? 9 : 4),
    card,
  })!;
}

interface Ask {
  card: number;
  theme: 'dark' | 'light';
  format: ShareFormatId;
  side: 'front' | 'back';
  /** How the card is turned, in degrees; left out for a card at rest */
  turn?: [number, number];
}

async function draw(ask: Ask): Promise<HTMLCanvasElement> {
  // as in the window: a card with one finish is drawn in it whatever is asked for
  const a = { ...ask, theme: finishOf(ask.card, ask.theme) };
  await Promise.all(
    [500, 600, 650, 700].map((w) => document.fonts.load(`${w} 24px "Figtree Variable"`)),
  );
  const canvas = document.createElement('canvas');
  Object.assign(canvas, CARD_SIZES[a.format]);
  const ctx = canvas.getContext('2d')!;
  (a.side === 'back' ? drawCardBack : drawCard)(ctx, {
    model: modelOf(a.card),
    theme: a.theme,
    format: a.format,
    face: { image: null, color: '#7cc9a2', initial: 'S' },
    mug: await loadCardMug(a.theme),
    light: a.turn ? lightAt(a.turn[0], a.turn[1]) : REST_LIGHT,
  });
  return canvas;
}

async function sheet(
  asks: Ask[],
  cols: number,
  cell: number,
  gap: number,
): Promise<[number, number]> {
  document.body.style.cssText = `margin:0;background:#efe6da;display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:${gap}px;padding:${gap}px;width:max-content`;
  document.body.replaceChildren();
  for (const a of asks) {
    const canvas = await draw(a);
    const look = lookOf(a.card, a.theme);
    const ratio = canvas.width / canvas.height;
    const units = a.format === 'x' || a.format === 'linkedin' ? 1200 : 1080;
    const round = (CARD_RADIUS / units) * cell;
    const hold = document.createElement('div');
    hold.style.cssText = `width:${cell}px;height:${cell / ratio}px;perspective:${cell * 2.3}px`;
    const solid = document.createElement('div');
    solid.style.cssText = `position:relative;width:100%;height:100%;transform-style:preserve-3d;transform:rotateX(${a.turn?.[0] ?? 0}deg) rotateY(${a.turn?.[1] ?? 0}deg)`;
    if (a.turn)
      for (let z = -4; z <= 4; z++) {
        const s = document.createElement('div');
        s.style.cssText = `position:absolute;inset:0;border-radius:${round}px;background:color-mix(in oklab,${look.edge.bright} ${35 + 65 * Math.abs(Math.sin((a.turn[1] * Math.PI) / 180))}%,${look.edge.dark});transform:translateZ(${(z * cell) / 800}px)`;
        solid.append(s);
      }
    // (a picture of the canvas: a window nobody sees does not show the canvas itself)
    const face = new Image();
    face.src = canvas.toDataURL('image/png');
    await face.decode();
    face.style.cssText = `position:absolute;inset:0;width:100%;height:100%;border-radius:${round}px;${a.turn ? `transform:translateZ(${(5 * cell) / 800}px)` : ''}`;
    solid.append(face);
    hold.append(solid);
    document.body.append(hold);
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const box = document.body.getBoundingClientRect();
  return [Math.ceil(box.width), Math.ceil(box.height)];
}

const single = async (a: Ask): Promise<string> => (await draw(a)).toDataURL('image/png');

async function time(
  a: Ask,
): Promise<{ rough: number; make: number; call: number; frame: number; worst: number }> {
  const t = performance.now();
  materialFor({ card: a.card, theme: a.theme, format: a.format, side: a.side }, true);
  const t0 = performance.now();
  const rough = t0 - t;
  materialFor({ card: a.card, theme: a.theme, format: a.format, side: a.side }, false);
  const make = performance.now() - t0;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, CARD_SIZES[a.format]);
  document.body.replaceChildren(canvas);
  const ctx = canvas.getContext('2d')!;
  const input = {
    model: modelOf(a.card),
    theme: a.theme,
    format: a.format,
    face: { image: null, color: '#7cc9a2', initial: 'S' },
    mug: await loadCardMug(a.theme),
  };
  const paint = a.side === 'back' ? drawCardBack : drawCard;
  const calls: number[] = [];
  const n = 60;
  let start = 0;
  for (let i = -8; i < n; i++) {
    if (i === 0) {
      ctx.getImageData(0, 0, 1, 1);
      start = performance.now();
    }
    const t = performance.now();
    paint(ctx, { ...input, light: lightAt(4, i * 1.5 - 40) });
    if (i >= 0) calls.push(performance.now() - t);
  }
  ctx.getImageData(0, 0, 1, 1); // waits for everything asked so far to be painted
  const frame = (performance.now() - start) / n;
  calls.sort((x, y) => x - y);
  return { rough, make, call: calls[n >> 1]!, frame, worst: calls[n - 1]! };
}

Object.assign(window, { cards: { sheet, single, time } });
