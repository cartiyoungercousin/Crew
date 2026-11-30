import { momentaryLufs, lowpassBiquad, runBiquad } from './loudness';
import { midiToHz } from './scale';
import { VOICES, WARM_RECIPES, recipeFor, type CueRecipe, type NoteSpec } from './recipes';

export const KIT_SAMPLE_RATE = 44100;
const TAIL_T60_FACTOR = 1.12;
/** Where the tail of the whole cue is cut and faded, relative to its peak */
const TRIM_DB = -66;
const FADE_OUT_MS = 8;
export const PEAK_CEILING = 0.89;
const TAPER_HZ = 3600;

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function taper(hz: number): number {
  return 1 / Math.sqrt(1 + (hz / TAPER_HZ) ** 8);
}

const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface PartialPlan {
  hz: number;
  amp: number;
  length: number;
  t60: number;
}

function planPartials(spec: NoteSpec, sr: number): PartialPlan[] {
  const voice = VOICES[spec.voice];
  const f0 = midiToHz(spec.midi);
  const tilt = clampNum((440 / f0) ** voice.tilt, 0.6, 2);
  const ring = spec.ring ?? 1;
  const level = spec.level ?? 1;
  const list = voice.partials.map((p) => ({ ratio: p.ratio, amp: p.amp, t60: p.t60 }));
  const first = voice.partials[0]!;
  if (voice.chorus) {
    list.push({ ratio: 1 + voice.chorus.detune, amp: voice.chorus.amp, t60: first.t60 });
  }
  const plans: PartialPlan[] = [];
  for (const p of list) {
    const hz = f0 * p.ratio;
    if (hz >= sr * 0.45) continue;
    const amp = level * p.amp * taper(hz);
    if (amp < 1e-4) continue;
    const t60 = p.t60 * ring * tilt;
    plans.push({ hz, amp, t60, length: Math.ceil(t60 * TAIL_T60_FACTOR * sr) });
  }
  return plans;
}

function noteEnd(spec: NoteSpec, sr: number): number {
  const start = Math.round((spec.at * sr) / 1000);
  let end = start;
  for (const p of planPartials(spec, sr)) end = Math.max(end, start + p.length);
  const voice = VOICES[spec.voice];
  if (voice.thump) {
    end = Math.max(end, start + Math.ceil(((voice.thump.ms * 1.2) / 1000) * sr));
  }
  return end;
}

function addNote(out: Float64Array, spec: NoteSpec, sr: number, seed: number): void {
  const voice = VOICES[spec.voice];
  const start = Math.round((spec.at * sr) / 1000);
  const level = spec.level ?? 1;
  const attackN = Math.max(1, Math.round((voice.attackMs * sr) / 1000));
  const glide = spec.glide ?? voice.glide;
  const tremolo = voice.tremolo;

  for (const part of planPartials(spec, sr)) {
    const n = Math.min(part.length, out.length - start);
    const w = (2 * Math.PI * part.hz) / sr;
    const decay = Math.exp(-6.907755 / (part.t60 * sr));
    let amp = part.amp;
    // the tremolo is a phasor too: gain = 1 - depth * (1 - cos) / 2, starting at full level
    const lw = tremolo ? (2 * Math.PI * tremolo.hz) / sr : 0;
    const lcw = Math.cos(lw);
    const lsw = Math.sin(lw);
    let lc = 1;
    let ls = 0;
    const wobble = tremolo ? tremolo.depth * 0.5 : 0;

    if (glide) {
      const k = Math.exp(-3 / ((glide.ms / 1000) * sr)); // 95 % settled after glide.ms
      let offset = glide.from - 1;
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const env = i < attackN ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attackN) : 1;
        const g = amp * env * (1 - wobble * (1 - lc));
        out[start + i] += g * Math.sin(phase);
        phase += w * (1 + offset);
        offset *= k;
        amp *= decay;
        const nlc = lc * lcw - ls * lsw;
        ls = lc * lsw + ls * lcw;
        lc = nlc;
      }
    } else {
      const cw = Math.cos(w);
      const sw = Math.sin(w);
      let c = 1;
      let s = 0;
      for (let i = 0; i < n; i++) {
        const env = i < attackN ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attackN) : 1;
        const g = amp * env * (1 - wobble * (1 - lc));
        out[start + i] += g * s;
        const nc = c * cw - s * sw;
        s = c * sw + s * cw;
        c = nc;
        amp *= decay;
        const nlc = lc * lcw - ls * lsw;
        ls = lc * lsw + ls * lcw;
        lc = nlc;
      }
    }
  }

  // the soft knock of mallet, felt or wood: low-passed noise with a fast fade-in and an exponential
  // end
  if (voice.thump) {
    const { lpHz, ms, amp } = voice.thump;
    const length = Math.min(Math.ceil(((ms * 1.2) / 1000) * sr), out.length - start);
    const rand = mulberry32(seed);
    const noise = new Float64Array(length);
    for (let i = 0; i < length; i++) noise[i] = rand() * 2 - 1;
    const shaped = runBiquad(noise, lowpassBiquad(lpHz, 0.707, sr));
    let sum = 0;
    for (let i = 0; i < length; i++) sum += shaped[i]! * shaped[i]!;
    const rms = Math.sqrt(sum / Math.max(1, length)) || 1;
    const scale = (amp * level * 0.7071) / rms;
    const rise = attackN;
    const decay = Math.exp(-6.907755 / ((ms / 1000) * sr));
    let e = 1;
    for (let i = 0; i < length; i++) {
      const fadeIn = i < rise ? i / rise : 1;
      out[start + i] += shaped[i]! * scale * fadeIn * e;
      e *= decay;
    }
  }
}

// One variation of a recipe as raw samples (not yet scaled to its loudness).
export function mixVariant(
  notes: readonly NoteSpec[],
  sr = KIT_SAMPLE_RATE,
  seed = 1,
): Float64Array {
  let length = 0;
  for (const n of notes) length = Math.max(length, noteEnd(n, sr));
  const mix = new Float64Array(length + 1);
  notes.forEach((spec, i) => addNote(mix, spec, sr, seed + i * 7919));

  // trim the inaudible tail and fade the end out, so the buffer never ends on a step
  let peak = 0;
  for (let i = 0; i < mix.length; i++) peak = Math.max(peak, Math.abs(mix[i]!));
  if (peak === 0) return new Float64Array(1);
  const floor = peak * 10 ** (TRIM_DB / 20);
  let end = mix.length;
  while (end > 1 && Math.abs(mix[end - 1]!) < floor) end--;
  const fade = Math.min(end, Math.round((FADE_OUT_MS / 1000) * sr));
  const out = mix.slice(0, end);
  for (let i = 0; i < fade; i++) out[end - 1 - i] *= i / fade;
  return out;
}

export interface RenderedCue {
  samples: Float32Array;
  sampleRate: number;
  /** The gain applied to land on the recipe's loudness */
  gain: number;
  peakLimited: boolean;
}

/** render one variation of a cue, scaled to its target loudness */
export function renderVariant(
  recipe: CueRecipe,
  variant: number,
  sr = KIT_SAMPLE_RATE,
): RenderedCue {
  const notes = recipe.variants[variant];
  if (!notes) throw new Error(`${recipe.event} has no variation ${variant}`);
  const raw = mixVariant(notes, sr, hashString(`${recipe.event}/${variant}`));
  const lufs = momentaryLufs(raw, sr);
  let gain = Number.isFinite(lufs) ? 10 ** ((recipe.lufs - lufs) / 20) : 1;
  let peak = 0;
  for (let i = 0; i < raw.length; i++) peak = Math.max(peak, Math.abs(raw[i]!));
  let peakLimited = false;
  if (peak * gain > PEAK_CEILING) {
    gain = PEAK_CEILING / peak;
    peakLimited = true;
  }
  const samples = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) samples[i] = raw[i]! * gain;
  return { samples, sampleRate: sr, gain, peakLimited };
}

// Render a cue by event name and variation index. Throws for an event the kit does not make.
export function renderCue(event: string, variant: number, sr = KIT_SAMPLE_RATE): RenderedCue {
  const recipe = recipeFor(event);
  if (!recipe) throw new Error(`no warm recipe for ${event}`);
  return renderVariant(recipe, variant, sr);
}

export function renderAll(
  sr = KIT_SAMPLE_RATE,
): { event: string; variant: number; recipe: CueRecipe; cue: RenderedCue }[] {
  const all: { event: string; variant: number; recipe: CueRecipe; cue: RenderedCue }[] = [];
  for (const recipe of WARM_RECIPES) {
    recipe.variants.forEach((_, variant) => {
      all.push({ event: recipe.event, variant, recipe, cue: renderVariant(recipe, variant, sr) });
    });
  }
  return all;
}
