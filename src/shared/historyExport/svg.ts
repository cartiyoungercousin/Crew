import { clockLabel, dateRange, shortDay } from './format';
import { DARK, LIGHT, type Palette, type Swatch } from './palette';
import { htmlText, wrapLines } from './text';
import type { ExportModel, Phase, Tone, TurnModel } from './types';
import { formatSpan } from '../runGraph';

const FONT = 13;
const LINE = 17;
const PAD_X = 12;
const PAD_Y = 9;
const CAPTION = 15;
const NODE_W = 300;
const WRAP = 38;
const BRANCH_W = 232;
const BRANCH_WRAP = 29;
const BRANCH_GAP = 40;
const GAP = 26;
const CHILD_GAP = 14;
const CARD_PAD = 14;
const HEAD_H = 34;
const CARD_GAP = 28;
const LANE_GAP = 40;
const LANE_HEAD = 34;
const MARGIN = 24;
const TITLE_H = 64;
const FOOT_H = 34;
const MIN_WIDTH = 560;
const MAX_LANE_COLUMNS = 4;
// Phases listed on a compact card.
const COMPACT_LINES = 5;
export const COMPACT_ABOVE = 6;

export const FONT_STACK =
  "Figtree, 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type NodeTone = Tone | 'prompt';
type Shape = 'box' | 'pill' | 'hex';

export interface NodeBox extends Rect {
  tone: NodeTone;
  shape: Shape;
  lines: string[];
  caption?: string;
  bold?: boolean;
}

export interface EdgeLine {
  d: string;
  dashed?: boolean;
  arrow?: boolean;
}

export interface CardBox extends Rect {
  turn: number;
  title: string;
  sub: string;
  color: string | null;
  nodes: NodeBox[];
  edges: EdgeLine[];
  /** The node of each top-level phase, for hand-off links (absolute once placed) */
  phaseNodes: Rect[];
  resultNode: Rect;
}

export interface LaneHead {
  x: number;
  w: number;
  label: string;
  color: string | null;
}

export interface Link {
  from: Rect;
  to: Rect;
  label: string;
}

export interface FlowLayout {
  width: number;
  height: number;
  top: number;
  bottom: number;
  cards: CardBox[];
  heads: LaneHead[];
  links: Link[];
  shownTurns: number;
  hiddenTurns: number;
  chrome: boolean;
}

export interface LayoutOptions {
  // Title band above and a footer line below (the PNG); off for the picture inside the HTML report.
  chrome?: boolean;
  maxHeight?: number;
  compact?: boolean;
}

const nodeHeight = (lines: number, caption: boolean): number =>
  Math.max(36, PAD_Y * 2 + lines * LINE + (caption ? CAPTION : 0));

function phaseNode(
  p: Phase,
  x: number,
  y: number,
  w: number,
  wrap: number,
  maxLines: number,
): NodeBox {
  const time =
    p.ms !== undefined && p.ms >= 5000 && p.kind !== 'helper' ? ` · ${formatSpan(p.ms)}` : '';
  const lines = wrapLines(`${p.title}${time}`, wrap, maxLines);
  return {
    x,
    y,
    w,
    h: nodeHeight(lines.length, false),
    tone: p.tone,
    shape: p.kind === 'approval' ? 'hex' : 'box',
    lines,
  };
}

const down = (x: number, y1: number, y2: number): string => `M${x} ${y1}V${y2}`;

function layoutCard(
  t: TurnModel,
  index: number,
  width: number,
  multiDay: boolean,
  single: boolean,
  compact: boolean,
): CardBox {
  const x0 = CARD_PAD;
  const cx = x0 + NODE_W / 2;
  const nodes: NodeBox[] = [];
  const edges: EdgeLine[] = [];
  const phaseNodes: Rect[] = [];
  let y = HEAD_H;

  const promptLines = wrapLines(t.prompt, WRAP, 4);
  const prompt: NodeBox = {
    x: x0,
    y,
    w: NODE_W,
    h: nodeHeight(promptLines.length, true),
    tone: 'prompt',
    shape: 'box',
    lines: promptLines,
    caption: 'You asked',
  };
  nodes.push(prompt);
  let prev: Rect = prompt;
  y += prompt.h + GAP;

  // the spine edge into the next node, and the edge a helper branch uses to rejoin it
  const into = (next: Rect, from: Rect): void => {
    edges.push({ d: down(cx, from.y + from.h, next.y), arrow: true });
  };

  // an overview of many turns: the phases become one node that lists them, so a week of work fits
  // on a page
  const phases = compact ? [] : t.phases;
  if (compact && t.phases.length > 0) {
    const shown = t.phases.slice(0, COMPACT_LINES);
    const lines = shown.flatMap((p) => wrapLines(`• ${p.title}`, WRAP, 1));
    if (t.phases.length > shown.length) lines.push(`+ ${t.phases.length - shown.length} more`);
    const worst: Tone = t.phases.some((p) => p.tone === 'failed') ? 'failed' : 'ok';
    const node: NodeBox = {
      x: x0,
      y,
      w: NODE_W,
      h: nodeHeight(lines.length, true),
      tone: worst === 'failed' ? 'failed' : 'neutral',
      shape: 'box',
      lines,
      caption: 'Did',
    };
    nodes.push(node);
    t.phases.forEach((_, pi) => (phaseNodes[pi] = node));
    into(node, prev);
    prev = node;
    y += node.h + GAP;
  }

  phases.forEach((p, pi) => {
    const node = phaseNode(p, x0, y, NODE_W, WRAP, 3);
    nodes.push(node);
    phaseNodes[pi] = node;
    into(node, prev);
    let rowH = node.h;
    if (p.kind === 'helper' && p.children && p.children.length > 0) {
      const bx = x0 + NODE_W + BRANCH_GAP;
      let by = y;
      let last: NodeBox | null = null;
      p.children.forEach((child, ci) => {
        const c = phaseNode(child, bx, by, BRANCH_W, BRANCH_WRAP, 2);
        nodes.push(c);
        if (ci === 0) {
          const y1 = node.y + Math.min(node.h / 2, 18);
          const y2 = c.y + c.h / 2;
          const mid = x0 + NODE_W + BRANCH_GAP / 2;
          edges.push({ d: `M${x0 + NODE_W} ${y1}H${mid}V${y2}H${bx}`, dashed: true, arrow: true });
        } else if (last)
          edges.push({ d: down(bx + BRANCH_W / 2, last.y + last.h, c.y), arrow: true });
        last = c;
        by += c.h + CHILD_GAP;
      });
      rowH = Math.max(node.h, by - CHILD_GAP - y);
      if (last) {
        const l: NodeBox = last;
        // it rejoins the main line half a gap above the next node
        const join = y + rowH + GAP / 2;
        edges.push({ d: `M${bx + BRANCH_W / 2} ${l.y + l.h}V${join}H${cx}`, dashed: true });
      }
    }
    prev = node;
    y += rowH + GAP;
  });

  const tone: Tone =
    t.outcome === 'done'
      ? 'ok'
      : t.outcome === 'error' || t.outcome === 'interrupted'
        ? 'failed'
        : 'neutral';
  const resultLines = wrapLines(t.result, WRAP + 2, 2);
  const result: NodeBox = {
    x: x0,
    y,
    w: NODE_W,
    h: nodeHeight(resultLines.length, false),
    tone,
    shape: 'pill',
    lines: resultLines,
    bold: true,
  };
  nodes.push(result);
  into(result, prev);
  const height = y + result.h + CARD_PAD;
  const when = multiDay
    ? `${shortDay(t.startedAt)} ${clockLabel(t.startedAt)}`
    : clockLabel(t.startedAt);
  return {
    x: 0,
    y: 0,
    w: width,
    h: height,
    turn: index,
    title: single ? when : `${when} · ${t.agentName}`,
    sub: '',
    color: t.color ?? null,
    nodes,
    edges,
    phaseNodes,
    resultNode: result,
  };
}

// how wide a turn's card needs to be: the spine, plus the branch column when a helper agent worked
// in it
const cardWidth = (t: TurnModel, compact: boolean): number =>
  compact ? CARD_PAD * 2 + NODE_W : fullWidth(t);

const fullWidth = (t: TurnModel): number =>
  CARD_PAD * 2 +
  NODE_W +
  (t.phases.some((p) => p.kind === 'helper' && (p.children?.length ?? 0) > 0)
    ? BRANCH_GAP + BRANCH_W
    : 0);

const shift = (r: Rect, dx: number, dy: number): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });

function arrange(model: ExportModel, count: number, chrome: boolean, compact: boolean): FlowLayout {
  const turns = model.turns.slice(0, count);
  if (turns.length === 0) {
    const top = chrome ? TITLE_H : MARGIN;
    return {
      width: MIN_WIDTH,
      height: top + 60,
      top,
      bottom: chrome ? FOOT_H : MARGIN,
      cards: [],
      heads: [],
      links: [],
      shownTurns: 0,
      hiddenTurns: 0,
      chrome,
    };
  }
  const multiDay = new Set(turns.map((t) => shortDay(t.startedAt))).size > 1;
  const columns = model.lanes.length > 1 && model.lanes.length <= MAX_LANE_COLUMNS;
  const groups: { label: string; color: string | null; indexes: number[] }[] = columns
    ? model.lanes
        .map((l) => ({
          label: l.agentName,
          color: l.color ?? null,
          indexes: l.turns.filter((i) => i < count),
        }))
        .filter((g) => g.indexes.length > 0)
    : [{ label: '', color: null, indexes: turns.map((_, i) => i) }];

  const top = chrome ? TITLE_H : MARGIN;
  const bottom = chrome ? FOOT_H : MARGIN;
  const cards: CardBox[] = [];
  const heads: LaneHead[] = [];
  let x = MARGIN;
  let maxY = top;
  const single =
    model.scope === 'turn' || (!columns && new Set(turns.map((t) => t.agentId)).size === 1);
  for (const group of groups) {
    const width = Math.max(...group.indexes.map((i) => cardWidth(turns[i] as TurnModel, compact)));
    let y = top;
    if (columns) {
      heads.push({ x, w: width, label: group.label, color: group.color });
      y += LANE_HEAD;
    }
    for (const i of group.indexes) {
      const card = layoutCard(
        turns[i] as TurnModel,
        i,
        width,
        multiDay,
        single || columns,
        compact,
      );
      const placed: CardBox = {
        ...card,
        x,
        y,
        nodes: card.nodes.map((n) => ({ ...n, ...shift(n, x, y) })),
        phaseNodes: card.phaseNodes.map((r) => shift(r, x, y)),
        resultNode: shift(card.resultNode, x, y),
      };
      // edges stay in card space and are moved by the group transform when drawn
      cards.push(placed);
      y += card.h + CARD_GAP;
    }
    maxY = Math.max(maxY, y - CARD_GAP);
    x += width + LANE_GAP;
  }
  const contentW = x - LANE_GAP + MARGIN;
  const width = Math.max(contentW, MIN_WIDTH);
  const offset = (width - contentW) / 2;
  if (offset > 0) {
    for (const c of cards) {
      c.x += offset;
      c.nodes = c.nodes.map((n) => ({ ...n, x: n.x + offset }));
      c.phaseNodes = c.phaseNodes.map((r) => ({ ...r, x: r.x + offset }));
      c.resultNode = { ...c.resultNode, x: c.resultNode.x + offset };
    }
    for (const h of heads) h.x += offset;
  }
  const links: Link[] = [];
  // in an overview of many turns the curves would only cross the cards
  if (columns && !compact) {
    const byTurn = new Map(cards.map((c) => [c.turn, c]));
    for (const h of model.handoffs) {
      const from = byTurn.get(h.fromTurn);
      const a = h.fromPhase === null ? from?.resultNode : from?.phaseNodes[h.fromPhase];
      const b = byTurn.get(h.toTurn)?.phaseNodes[h.toPhase];
      if (a && b)
        links.push({
          from: a,
          to: b,
          label: `used ${h.files[0] ?? 'files'}${h.files.length > 1 ? ` +${h.files.length - 1}` : ''}`,
        });
    }
  }
  return {
    width,
    height: maxY + bottom,
    top,
    bottom,
    cards,
    heads,
    links,
    shownTurns: count,
    hiddenTurns: model.turns.length - count,
    chrome,
  };
}

// Place everything. With `maxHeight`, only the first turns that fit are drawn (at least one).
export function layoutFlow(model: ExportModel, options: LayoutOptions = {}): FlowLayout {
  const chrome = options.chrome ?? false;
  const total = model.turns.length;
  let count = Math.max(1, total);
  const compact = options.compact ?? total > COMPACT_ABOVE;
  let layout = arrange(model, count, chrome, compact);
  const max = options.maxHeight;
  if (max !== undefined) {
    while (layout.height > max && count > 1) {
      count = Math.max(1, count - Math.max(1, Math.ceil(count * 0.1)));
      layout = arrange(model, count, chrome, compact);
    }
  }
  return layout;
}

export interface DrawOptions {
  // `auto` follows the viewer's light or dark setting (inside an HTML page); the others are fixed
  // (a PNG).
  theme: 'light' | 'dark' | 'auto';
  background: boolean;
  /** Unique within a page that holds more than one picture */
  idPrefix?: string;
  heading?: { title: string; sub: string; foot: string };
}

const fillOf = (color: string | null): string =>
  color !== null && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color) ? ` style="fill:${color}"` : '';

const f1 = (n: number): string => String(Math.round(n * 10) / 10);

function rules(p: Palette, prefix: string): string {
  const sw = (name: string, s: Swatch, extra = ''): string =>
    `.${prefix}-n-${name}{fill:${s.fill};stroke:${s.stroke};${extra}}.${prefix}-t-${name}{fill:${s.text}}`;
  return [
    `.${prefix}-bg{fill:${p.page}}`,
    `.${prefix}-card{fill:${p.card};stroke:${p.line};stroke-opacity:.45}`,
    sw('prompt', p.prompt),
    sw('ok', p.ok),
    sw('failed', p.failed, 'stroke-width:2;'),
    sw('approval', p.approval, 'stroke-dasharray:5 4;'),
    sw('helper', p.helper),
    sw('neutral', p.neutral),
    `.${prefix}-line{stroke:${p.line};fill:none;stroke-width:1.5}`,
    `.${prefix}-arrow{fill:${p.line}}`,
    `.${prefix}-link{stroke:${p.accent};fill:none;stroke-width:2;stroke-dasharray:6 4}`,
    `.${prefix}-pill{fill:${p.card};stroke:${p.accent}}`,
    `.${prefix}-ink{fill:${p.ink}}.${prefix}-soft{fill:${p.soft}}.${prefix}-faint{fill:${p.faint}}`,
  ].join('');
}

function styleBlock(theme: DrawOptions['theme'], prefix: string): string {
  if (theme === 'dark') return rules(DARK, prefix);
  if (theme === 'light') return rules(LIGHT, prefix);
  return `${rules(LIGHT, prefix)}@media (prefers-color-scheme: dark){${rules(DARK, prefix)}}`;
}

function drawNode(n: NodeBox, prefix: string): string {
  const cls = `${prefix}-n-${n.tone}`;
  let shape: string;
  if (n.shape === 'hex') {
    const c = 10;
    const pts = [
      [n.x + c, n.y],
      [n.x + n.w - c, n.y],
      [n.x + n.w, n.y + n.h / 2],
      [n.x + n.w - c, n.y + n.h],
      [n.x + c, n.y + n.h],
      [n.x, n.y + n.h / 2],
    ]
      .map(([px, py]) => `${f1(px as number)},${f1(py as number)}`)
      .join(' ');
    shape = `<polygon class="${cls}" points="${pts}"/>`;
  } else {
    const rx = n.shape === 'pill' ? n.h / 2 : 8;
    shape = `<rect class="${cls}" x="${f1(n.x)}" y="${f1(n.y)}" width="${f1(n.w)}" height="${f1(n.h)}" rx="${f1(rx)}"/>`;
  }
  const textX = n.shape === 'pill' ? n.x + n.h / 2 : n.x + PAD_X + (n.shape === 'hex' ? 4 : 0);
  let y = n.y + PAD_Y;
  let text = '';
  if (n.caption) {
    text += `<text class="${prefix}-t-${n.tone}" x="${f1(textX)}" y="${f1(y + 10)}" font-size="11" font-weight="600" opacity=".7">${htmlText(n.caption.toUpperCase())}</text>`;
    y += CAPTION;
  }
  n.lines.forEach((line, i) => {
    text += `<text class="${prefix}-t-${n.tone}" x="${f1(textX)}" y="${f1(y + i * LINE + 12)}" font-size="${FONT}"${n.bold ? ' font-weight="600"' : ''}>${htmlText(line)}</text>`;
  });
  return shape + text;
}

export function describeFlow(model: ExportModel, layout: FlowLayout): string {
  const t = model.totals;
  const parts = [
    `${model.name}: a flowchart of ${layout.shownTurns} ${layout.shownTurns === 1 ? 'turn' : 'turns'}`,
  ];
  const first = model.turns[0];
  if (first) parts.push(`starting with "${first.prompt}"`);
  parts.push(`${t.files} files changed`);
  return `${parts.join(', ')}.`;
}

export function drawSvg(model: ExportModel, layout: FlowLayout, options: DrawOptions): string {
  const prefix = `${options.idPrefix ?? 'hx'}`;
  const { width, height } = layout;
  const marker = `${prefix}-arrowhead`;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(width)} ${f1(height)}" width="${f1(width)}" height="${f1(height)}" role="img" aria-labelledby="${prefix}-title ${prefix}-desc" font-family="${htmlText(FONT_STACK)}">`,
  );
  parts.push(`<title id="${prefix}-title">${htmlText(`Flowchart: ${model.name}`)}</title>`);
  parts.push(`<desc id="${prefix}-desc">${htmlText(describeFlow(model, layout))}</desc>`);
  parts.push(`<style>${styleBlock(options.theme, prefix)}</style>`);
  parts.push(
    `<defs><marker id="${marker}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path class="${prefix}-arrow" d="M0 1L10 5L0 9z"/></marker></defs>`,
  );
  if (options.background)
    parts.push(`<rect class="${prefix}-bg" width="${f1(width)}" height="${f1(height)}"/>`);

  if (layout.chrome && options.heading) {
    parts.push(
      `<text class="${prefix}-ink" x="${MARGIN}" y="30" font-size="20" font-weight="700">${htmlText(options.heading.title)}</text>`,
      `<text class="${prefix}-soft" x="${MARGIN}" y="50" font-size="12.5">${htmlText(options.heading.sub)}</text>`,
    );
  }
  for (const head of layout.heads) {
    parts.push(
      `<circle cx="${f1(head.x + 7)}" cy="${f1(layout.top + 12)}" r="6" class="${prefix}-n-neutral"${fillOf(head.color)}/>`,
      `<text class="${prefix}-ink" x="${f1(head.x + 22)}" y="${f1(layout.top + 17)}" font-size="15" font-weight="700">${htmlText(head.label)}</text>`,
    );
  }
  for (const card of layout.cards) {
    parts.push(
      `<g>`,
      `<rect class="${prefix}-card" x="${f1(card.x)}" y="${f1(card.y)}" width="${f1(card.w)}" height="${f1(card.h)}" rx="12"/>`,
      `<circle cx="${f1(card.x + CARD_PAD + 5)}" cy="${f1(card.y + 18)}" r="5" class="${prefix}-n-neutral"${fillOf(card.color)}/>`,
      `<text class="${prefix}-ink" x="${f1(card.x + CARD_PAD + 18)}" y="${f1(card.y + 22)}" font-size="13" font-weight="600">${htmlText(card.title)}</text>`,
    );
    // edges are in card space
    const dx = card.x;
    const dy = card.y;
    parts.push(`<g transform="translate(${f1(dx)} ${f1(dy)})">`);
    for (const e of card.edges) {
      parts.push(
        `<path class="${prefix}-line" d="${e.d}"${e.dashed ? ' stroke-dasharray="5 4"' : ''}${e.arrow ? ` marker-end="url(#${marker})"` : ''}/>`,
      );
    }
    parts.push('</g>');
    // nodes are already placed in picture space
    for (const n of card.nodes) parts.push(drawNode(n, prefix));
    parts.push('</g>');
  }
  for (const link of layout.links) {
    const a = link.from;
    const b = link.to;
    const right = b.x > a.x;
    const x1 = right ? a.x + a.w : a.x;
    const x2 = right ? b.x : b.x + b.w;
    const y1 = a.y + a.h / 2;
    const y2 = b.y + b.h / 2;
    const mx = (x1 + x2) / 2;
    parts.push(
      `<path class="${prefix}-link" d="M${f1(x1)} ${f1(y1)}C${f1(mx)} ${f1(y1)} ${f1(mx)} ${f1(y2)} ${f1(x2)} ${f1(y2)}" marker-end="url(#${marker})"/>`,
    );
    const label = link.label.length > 34 ? `${link.label.slice(0, 33)}…` : link.label;
    const lw = label.length * 6.4 + 14;
    const my = (y1 + y2) / 2;
    parts.push(
      `<rect class="${prefix}-pill" x="${f1(mx - lw / 2)}" y="${f1(my - 11)}" width="${f1(lw)}" height="22" rx="11"/>`,
      `<text class="${prefix}-ink" x="${f1(mx)}" y="${f1(my + 4)}" font-size="11.5" text-anchor="middle">${htmlText(label)}</text>`,
    );
  }
  if (layout.chrome && options.heading) {
    const note =
      layout.hiddenTurns > 0
        ? `${options.heading.foot} · showing the first ${layout.shownTurns} of ${model.turns.length} turns`
        : options.heading.foot;
    parts.push(
      `<text class="${prefix}-faint" x="${MARGIN}" y="${f1(layout.height - 12)}" font-size="11.5">${htmlText(note)}</text>`,
    );
  }
  parts.push('</svg>');
  return parts.join('');
}

// the heading a PNG carries.
export function headingOf(model: ExportModel): { title: string; sub: string; foot: string } {
  const first = model.turns[0];
  const last = model.turns.at(-1);
  const span = first && last ? dateRange(first.startedAt, last.endedAt ?? last.startedAt) : '';
  const t = model.totals;
  return {
    title: model.name,
    sub: [
      model.scope === 'turn' ? 'Crew run' : 'Crew history',
      model.rangeLabel,
      span,
      `${t.turns} ${t.turns === 1 ? 'turn' : 'turns'}`,
    ]
      .filter(Boolean)
      .join(' · '),
    foot: 'Made by Crew from what it recorded. File names, no file contents.',
  };
}

export const svgDataUrl = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function pngPlan(layout: FlowLayout): { width: number; height: number; scale: number } {
  const scale = Math.min(2, 4096 / layout.width, 4096 / layout.height);
  return {
    scale,
    width: Math.max(200, Math.round(layout.width * scale)),
    height: Math.max(200, Math.round(layout.height * scale)),
  };
}

// The tallest picture the PNG tries to hold (beyond it, the first turns are drawn and the footer
// says so)
export const PNG_MAX_HEIGHT = 4000;
