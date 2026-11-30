// Pure logic for the desk props that show live information (monitor output, traffic light, memory
// gauge)

import type { ContextInfo, LastTest, OutputTail } from '@shared/agent';
import { tailLines } from '@shared/monitor';
import { contextLevel, contextPercent, type ContextLevel } from '@shared/sessionMonitor';
import { isTestCommand } from '@shared/testCommand';

export const TAIL_ROWS = 7;
/** Characters per line the canvas holds at its font size; longer lines are cut with an ellipsis */
export const TAIL_COLS = 38;
export const TAIL_MIN_INTERVAL_MS = 250;
export const IDLE_TAIL_MS = 60_000;

export type TailRowKind = 'out' | 'error' | 'prompt';

export interface TailRow {
  text: string;
  kind: TailRowKind;
}

export function cleanLine(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
      .replace(/\t/g, '  ')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
  );
}

export function layoutTail(
  tail: string,
  isError: boolean,
  rows = TAIL_ROWS,
  cols = TAIL_COLS,
): TailRow[] {
  const kind: TailRowKind = isError ? 'error' : 'out';
  const out: TailRow[] = tailLines(cleanLine(tail.replace(/\r\n?/g, '\n')), rows, cols).map(
    (text) => ({
      text,
      kind,
    }),
  );
  out.push({ text: '$', kind: 'prompt' });
  return out;
}

export function tailCacheKey(rows: readonly TailRow[]): string {
  let key = '';
  for (const row of rows) key += `${row.kind[0]}${row.text}\n`;
  return key;
}

export function showsTail(input: {
  hasTail: boolean;
  tailTs: number;
  now: number;
  monitorIdle: boolean;
}): boolean {
  if (!input.hasTail) return false;
  if (!input.monitorIdle) return true;
  return input.now - input.tailTs < IDLE_TAIL_MS;
}

export class RedrawGate {
  private last = Number.NEGATIVE_INFINITY;
  constructor(private readonly minMs = TAIL_MIN_INTERVAL_MS) {}

  ready(now: number): boolean {
    return now - this.last >= this.minMs;
  }

  accept(now: number): void {
    this.last = now;
  }
}

export function mixHex(a: string, b: string, t: number): string {
  const parse = (hex: string): [number, number, number] => {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const mix = (x: number, y: number): number => Math.round(x + (y - x) * t);
  const hex = (n: number): string => n.toString(16).padStart(2, '0');
  return `#${hex(mix(ar, br))}${hex(mix(ag, bg))}${hex(mix(ab, bb))}`;
}

/** Did a new tail arrive (a different text, error flag or tool call)? Cheap: only on agent updates. */
export function tailChanged(prev: OutputTail | null, next: OutputTail | null): boolean {
  if (prev === next) return false;
  if (!prev || !next) return true;
  return (
    prev.tail !== next.tail || prev.isError !== next.isError || prev.toolUseId !== next.toolUseId
  );
}

export type LightState = 'pass' | 'fail' | 'running' | 'none';

const RUNNING_LABEL = /^Running `(.*?)`?$/;

export function isTestRunning(agent: {
  label: string;
  activeTool: { kind: string } | null;
}): boolean {
  if (!agent.activeTool || agent.activeTool.kind !== 'command') return false;
  const match = RUNNING_LABEL.exec(agent.label);
  return match ? isTestCommand(match[1] ?? '') : false;
}

export function trafficLightState(agent: {
  lastTest: Pick<LastTest, 'passed'> | null;
  label: string;
  activeTool: { kind: string } | null;
}): LightState {
  if (isTestRunning(agent)) return 'running';
  if (!agent.lastTest) return 'none';
  return agent.lastTest.passed ? 'pass' : 'fail';
}

export interface Lamps {
  red: boolean;
  yellow: boolean;
  green: boolean;
}

export function lampsFor(state: LightState): Lamps {
  return { red: state === 'fail', yellow: state === 'running', green: state === 'pass' };
}

export interface GaugeTarget {
  fill: number;
  /** 'none' while the CLI has not reported a context window (the gauge is dim and empty) */
  level: ContextLevel | 'none';
}

export function gaugeTarget(context: ContextInfo | null): GaugeTarget {
  if (!context || !(context.window > 0)) return { fill: 0, level: 'none' };
  return { fill: contextPercent(context) / 100, level: contextLevel(context) };
}

export function easeToward(current: number, target: number, dt: number, rate = 5): number {
  const next = current + (target - current) * Math.min(1, Math.max(0, dt) * rate);
  return Math.abs(target - next) < 0.002 ? target : next;
}

export function modelChipText(
  model: string | null,
  short: (model: string) => string,
): string | null {
  const trimmed = model?.trim();
  return trimmed ? short(trimmed) : null;
}
