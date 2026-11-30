// Renders the ambience layer to samples with an OfflineAudioContext

import type { AmbientSource } from './ambientSources';
import { AmbienceEngine } from './AmbienceEngine';
import type { Fallback } from './mixer';

export const RENDER_STEP_S = 0.2;
export const DEFAULT_SETTLE_S = 8;

// A change in what the layer is told, at a time (seconds from the start of the kept part).
export interface RenderStep {
  at: number;
  sources?: AmbientSource[];
  hour?: number;
  allowed?: boolean;
  fallback?: Fallback;
}

export interface RenderScenario {
  name: string;
  seconds: number;
  steps: RenderStep[];
  seed?: number;
  sampleRate?: number;
  settle?: number;
  busGain?: number;
}

export interface RenderResult {
  name: string;
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
  /** The beds that ran at the end and how many nodes they used */
  stats: { beds: string[]; nodes: number; sources: number };
  renderMs: number;
}

export async function renderScenario(scenario: RenderScenario): Promise<RenderResult> {
  const sr = scenario.sampleRate ?? 44100;
  const settle = scenario.settle ?? DEFAULT_SETTLE_S;
  const total = settle + scenario.seconds;
  const started = performance.now();
  const ctx = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
  const out = ctx.createGain();
  out.gain.value = scenario.busGain ?? 1;
  out.connect(ctx.destination);
  const engine = new AmbienceEngine({ ctx, destination: out, seed: scenario.seed ?? 1 });
  engine.set({ allowed: true, fallback: false, hour: 12, sources: [] });

  const steps = [...scenario.steps].sort((a, b) => a.at - b.at);
  let next = 0;
  let stats = engine.stats();
  for (let t = 0; t < total; t += RENDER_STEP_S) {
    const kept = Math.max(0, t - settle);
    while (next < steps.length && steps[next]!.at <= kept) {
      const s = steps[next++]!;
      engine.set({
        ...(s.sources ? { sources: s.sources } : {}),
        ...(s.hour !== undefined ? { hour: s.hour } : {}),
        ...(s.allowed !== undefined ? { allowed: s.allowed } : {}),
        ...(s.fallback !== undefined ? { fallback: s.fallback } : {}),
      });
    }
    engine.update(t, RENDER_STEP_S);
    stats = engine.stats();
  }
  const rendered = await ctx.startRendering();
  const from = Math.round(settle * sr);
  const left = rendered.getChannelData(0).slice(from);
  const right = rendered.getChannelData(1).slice(from);
  return {
    name: scenario.name,
    sampleRate: sr,
    left,
    right,
    stats: { beds: stats.beds, nodes: stats.nodes, sources: stats.sources },
    renderMs: performance.now() - started,
  };
}

export function floatsToBase64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
