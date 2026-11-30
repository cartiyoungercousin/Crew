export type AmbientKind =
  | 'waterfall'
  | 'stream'
  | 'fountain'
  | 'rain'
  | 'wind'
  | 'leaves'
  | 'birds'
  | 'night-insects'
  | 'waves'
  | 'city'
  | 'fire';

export interface AmbientSource {
  kind: AmbientKind;
  level: number;
  pan: number;
}

type Listener = (sources: readonly AmbientSource[]) => void;

const byProducer = new Map<string, readonly AmbientSource[]>();
const listeners = new Set<Listener>();
let merged: readonly AmbientSource[] = [];

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}

function rebuild(): void {
  const all: AmbientSource[] = [];
  for (const list of byProducer.values()) for (const s of list) all.push(s);
  merged = all;
  for (const l of listeners) l(merged);
}

export function publishAmbient(producer: string, sources: readonly AmbientSource[]): void {
  const clean = sources
    .filter((s) => s.level > 0.001)
    .map((s) => ({ kind: s.kind, level: clamp(s.level, 0, 1), pan: clamp(s.pan, -1, 1) }));
  const prev = byProducer.get(producer) ?? [];
  const same =
    prev.length === clean.length &&
    prev.every(
      (p, i) =>
        p.kind === clean[i]!.kind &&
        Math.abs(p.level - clean[i]!.level) < 0.02 &&
        Math.abs(p.pan - clean[i]!.pan) < 0.05,
    );
  if (same) return;
  if (clean.length === 0) byProducer.delete(producer);
  else byProducer.set(producer, clean);
  rebuild();
}

export function currentAmbient(): readonly AmbientSource[] {
  return merged;
}

export function subscribeAmbient(listener: Listener): () => void {
  listeners.add(listener);
  listener(merged);
  return () => {
    listeners.delete(listener);
  };
}

export function resetAmbientForTests(): void {
  byProducer.clear();
  merged = [];
}
