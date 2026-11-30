import { formatSpan } from '../runGraph';
import { clockLabel, shortDay } from './format';
import { LIGHT, type Swatch } from './palette';
import { clip, mermaidText, wrapLines } from './text';
import type { ExportModel, Phase, Tone, TurnModel } from './types';

const WIDTH = 34;

// A label: raw words wrapped, each line escaped, joined with Mermaid's own line break.
function label(text: string, lines = 3, width = WIDTH): string {
  return wrapLines(text, width, lines).map(mermaidText).join('<br/>');
}

function swatch(name: string, s: Swatch, extra = ''): string {
  return `  classDef ${name} fill:${s.fill},stroke:${s.stroke},color:${s.text}${extra}`;
}

function phaseText(p: Phase): string {
  const time = p.ms !== undefined && p.ms >= 5000 ? ` · ${formatSpan(p.ms)}` : '';
  return `${p.title}${p.kind === 'helper' ? '' : time}`;
}

function node(id: string, p: Phase): string {
  const text = label(phaseText(p));
  const cls = p.tone;
  if (p.kind === 'approval') return `${id}{{"${text}"}}:::${cls}`;
  if (p.kind === 'more') return `${id}("${text}"):::neutral`;
  return `${id}["${text}"]:::${cls}`;
}

const toneClass = (tone: Tone): string => tone;

export interface MermaidResult {
  text: string;
  shownTurns: number;
  edges: number;
}

// Draw the first `maxTurns` turns (all by default).
export function buildMermaid(model: ExportModel, maxTurns = Infinity): MermaidResult {
  const turns = model.turns.slice(0, Math.max(0, maxTurns));
  const out: string[] = ['flowchart TD'];
  out.push(swatch('prompt', LIGHT.prompt));
  out.push(swatch('ok', LIGHT.ok));
  out.push(swatch('failed', LIGHT.failed, ',stroke-width:2px'));
  out.push(swatch('approval', LIGHT.approval, ',stroke-dasharray:5 4'));
  out.push(swatch('helper', LIGHT.helper));
  out.push(swatch('neutral', LIGHT.neutral));
  if (turns.length === 0) {
    out.push(`  empty["${label('Nothing was recorded for this range')}"]:::neutral`);
    return { text: `${out.join('\n')}\n`, shownTurns: 0, edges: 0 };
  }

  const edges: string[] = [];
  const multi = model.lanes.length > 1;
  const sameDay = new Set(turns.map((t) => shortDay(t.startedAt))).size === 1;

  const drawTurn = (t: TurnModel, i: number, indent: string): void => {
    const when =
      model.scope === 'turn' || sameDay
        ? clockLabel(t.startedAt)
        : `${shortDay(t.startedAt)} ${clockLabel(t.startedAt)}`;
    const title = multi || model.scope === 'turn' ? when : `${when} · ${t.agentName}`;
    out.push(`${indent}subgraph turn${i}["${mermaidText(clip(title, 60))}"]`);
    const pad = `${indent}  `;
    out.push(`${pad}t${i}p("${label(`You asked: ${t.prompt}`, 4, 36)}"):::prompt`);
    let prev = `t${i}p`;
    t.phases.forEach((phase, pi) => {
      const id = `t${i}n${pi + 1}`;
      out.push(`${pad}${node(id, phase)}`);
      edges.push(`  ${prev} --> ${id}`);
      if (phase.kind === 'helper' && phase.children && phase.children.length > 0) {
        let last = id;
        phase.children.forEach((child, ci) => {
          const cid = `${id}c${ci + 1}`;
          out.push(`${pad}${node(cid, child)}`);
          edges.push(`  ${last} ${ci === 0 ? '-.->' : '-->'} ${cid}`);
          last = cid;
        });
        // the branch rejoins the main line at the next node (or at the end of the turn)
        const next = pi + 1 < t.phases.length ? `t${i}n${pi + 2}` : `t${i}r`;
        edges.push(`  ${last} -.-> ${next}`);
      }
      prev = id;
    });
    const resultTone: Tone =
      t.outcome === 'done'
        ? 'ok'
        : t.outcome === 'error' || t.outcome === 'interrupted'
          ? 'failed'
          : 'neutral';
    out.push(`${pad}t${i}r(["${label(t.result, 2, 36)}"]):::${toneClass(resultTone)}`);
    edges.push(`  ${prev} --> t${i}r`);
    out.push(`${indent}end`);
  };

  if (multi) {
    model.lanes.forEach((lane, li) => {
      const mine = lane.turns.filter((i) => i < turns.length);
      if (mine.length === 0) return;
      out.push(`  subgraph lane${li}["${mermaidText(clip(lane.agentName, 40))}"]`);
      for (const i of mine) drawTurn(turns[i] as TurnModel, i, '    ');
      out.push('  end');
    });
  } else turns.forEach((t, i) => drawTurn(t, i, '  '));

  // one agent's next turn follows its last
  for (const lane of model.lanes) {
    const mine = lane.turns.filter((i) => i < turns.length);
    for (let k = 1; k < mine.length; k++) edges.push(`  t${mine[k - 1]}r -.-> t${mine[k]}p`);
  }
  for (const h of model.handoffs) {
    if (h.fromTurn >= turns.length || h.toTurn >= turns.length) continue;
    const from = h.fromPhase === null ? `t${h.fromTurn}r` : `t${h.fromTurn}n${h.fromPhase + 1}`;
    const to = `t${h.toTurn}n${h.toPhase + 1}`;
    edges.push(`  ${from} ==>|"${mermaidText(`used ${h.files.join(', ')}`)}"| ${to}`);
  }
  out.push(...edges);
  return { text: `${out.join('\n')}\n`, shownTurns: turns.length, edges: edges.length };
}

export const toMermaid = (model: ExportModel): string => buildMermaid(model).text;

export function fitMermaid(model: ExportModel, maxChars = 40_000, maxEdges = 400): MermaidResult {
  let count = model.turns.length;
  let result = buildMermaid(model, count);
  while ((result.text.length > maxChars || result.edges > maxEdges) && count > 1) {
    count = Math.max(1, Math.floor(count * 0.7));
    result = buildMermaid(model, count);
  }
  return result;
}
