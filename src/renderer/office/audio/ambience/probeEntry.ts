import { Bag, ControlHub, NoiseBank, type Kit } from './graph';
import { analyticBand, bandVariance } from './measure';
import { mulberry32 } from './rng';
import { fft } from '../warm/analysis';

const SR = 44100;
const SECONDS = 20;

async function renderMono(build: (ctx: OfflineAudioContext, bank: NoiseBank) => AudioNode) {
  const ctx = new OfflineAudioContext(1, SR * (SECONDS + 4), SR);
  const bank = new NoiseBank(ctx, 1);
  build(ctx, bank).connect(ctx.destination);
  const rendered = await ctx.startRendering();
  return rendered.getChannelData(0).slice(SR * 4);
}

/** The strongest lines of the spectrum of x squared (the power envelope) between 20 Hz and 6 kHz */
export function envelopeLines(x: Float32Array, top = 4): { hz: number; db: number }[] {
  const len = x.length;
  let size = 1;
  while (size < len) size <<= 1;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let mean = 0;
  for (let i = 0; i < len; i++) mean += x[i]! * x[i]!;
  mean /= len;
  for (let i = 0; i < len; i++)
    re[i] = (x[i]! * x[i]! - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1)));
  fft(re, im);
  const binHz = SR / size;
  const n = size / 2;
  const p = new Float64Array(n);
  for (let k = 0; k < n; k++) p[k] = re[k]! * re[k]! + im[k]! * im[k]!;
  const w = Math.max(50, Math.round(100 / binHz));
  const lo = Math.ceil(20 / binHz);
  const hi = Math.floor(6000 / binHz);
  const peaks: { hz: number; db: number }[] = [];
  let acc = 0;
  for (let k = lo; k < Math.min(n, lo + 2 * w + 1); k++) acc += p[k]!;
  for (let k = lo + w; k < hi - w; k++) {
    const db = 10 * Math.log10(p[k]! / ((acc - p[k]!) / (2 * w)));
    if (db > 10 && p[k]! >= p[k - 1]! && p[k]! >= p[k + 1]!)
      peaks.push({ hz: Math.round(k * binHz * 10) / 10, db: Math.round(db * 10) / 10 });
    acc += p[k + w + 1]! - p[k - w]!;
  }
  return peaks.sort((a, b) => b.db - a.db).slice(0, top);
}

function loop(ctx: OfflineAudioContext, buffer: AudioBuffer, rate: number): AudioNode {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.playbackRate.value = rate;
  s.start(0, 0);
  return s;
}

async function splashLayer(drift: boolean): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, SR * (SECONDS + 4), SR);
  const rng = mulberry32(7);
  const bank = new NoiseBank(ctx, 1);
  const kit: Kit = { ctx, bank, controls: new ControlHub(ctx, bank, rng), rng, live: false };
  const bag = new Bag(kit);
  const src = bag.noise('white', 'a', { mono: true, wander: drift });
  const filter = bag.biquad('bandpass', 6600, 0.5);
  src.connect(filter);
  filter.connect(ctx.destination);
  bag.start(0);
  if (drift) for (let t = 3; t < SECONDS + 4; t += 3.7) bag.wander(t);
  return (await ctx.startRendering()).getChannelData(0).slice(SR * 4);
}

function roughIndex(x: Float32Array, loHz: number, hiHz: number): number {
  const band = analyticBand(x, SR, loHz, hiHz);
  const env = new Float64Array(band.re.length);
  let mean = 0;
  for (let i = 0; i < env.length; i++) {
    env[i] = Math.hypot(band.re[i]!, band.im[i]!);
    mean += env[i]!;
  }
  mean /= env.length;
  return Math.round((Math.sqrt(bandVariance(env, SR, 20, 300)) / mean) * 1000) / 1000;
}

(globalThis as unknown as Record<string, unknown>)['__ambProbe'] = {
  async lines() {
    const out: Record<string, unknown> = {};
    for (const [color, rate] of [
      ['white', 1],
      ['white', 1.003],
      ['white', 1.07],
      ['pink', 1],
      ['pink', 1.07],
    ] as const) {
      const x = await renderMono((ctx, bank) => loop(ctx, bank.noiseMono(color, 'a'), rate));
      out[`${color} noise played at a speed of ${rate}`] = envelopeLines(x);
    }
    return out;
  },
  async splash() {
    return {
      'old splash layer, speed drifting (5 to 16 kHz band)': roughIndex(
        await splashLayer(true),
        5000,
        16000,
      ),
      'old splash layer, speed fixed at 1 (5 to 16 kHz band)': roughIndex(
        await splashLayer(false),
        5000,
        16000,
      ),
    };
  },
};
