// The Warm kit as the player sees it

import type { AudioConfig, SfxEventDef } from '../audioConfig';
import type { BufferLike, SynthSource } from '../sfx';
import { WARM_RECIPES, parseWarmId, recipeFor, warmId, type CueRecipe } from './recipes';
import { renderVariant } from './synth';

/** The event definition of a recipe: made ids as files, no gain or rate (the buffers carry the mix) */
export function warmEventDef(recipe: CueRecipe): SfxEventDef {
  const def: SfxEventDef = {
    files: recipe.variants.map((_, i) => warmId(recipe.event, i)),
    // the renderer already scaled every buffer to the recipe's loudness: nothing to add here
    gainDb: 0,
    rate: 1,
    pitchVariance: recipe.pitchVariance,
  };
  if (recipe.maxPerSecond !== undefined) def.maxPerSecond = recipe.maxPerSecond;
  if (recipe.repeat) def.repeat = { ...recipe.repeat };
  if (recipe.stepped) def.stepped = true;
  if (recipe.kind === 'stinger') def.kind = 'stinger';
  return def;
}

export const WARM_FOLEY_TONE = {
  events: ['pageFlip', 'handoffPaper'],
  lowpassHz: 2000,
  makeupDb: 3,
} as const;

export function applyWarmKit(config: AudioConfig): AudioConfig {
  const events: Record<string, SfxEventDef> = { ...config.events };
  for (const recipe of WARM_RECIPES) events[recipe.event] = warmEventDef(recipe);
  events['toggle'] = events['toggleOn']!;
  for (const name of WARM_FOLEY_TONE.events) {
    const base = events[name];
    if (!base) continue;
    events[name] = {
      ...base,
      lowpassHz: WARM_FOLEY_TONE.lowpassHz,
      gainDb: base.gainDb + WARM_FOLEY_TONE.makeupDb,
    };
  }
  return { ...config, events };
}

export type MakeBuffer = (samples: Float32Array, sampleRate: number) => BufferLike;

// the synth source of the Warm kit: owns the `synth:warm/...` ids and renders them on demand.
export class WarmSynth implements SynthSource {
  renderedMs = 0;
  maxRenderMs = 0;
  rendered = 0;

  constructor(
    private readonly makeBuffer: MakeBuffer,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  owns(id: string): boolean {
    return parseWarmId(id) !== null;
  }

  render(id: string): BufferLike | null {
    const parsed = parseWarmId(id);
    if (!parsed) return null;
    const recipe = recipeFor(parsed.event);
    if (!recipe || !recipe.variants[parsed.variant]) return null;
    const started = this.clock();
    const { samples, sampleRate } = renderVariant(recipe, parsed.variant);
    const buffer = this.makeBuffer(samples, sampleRate);
    const took = this.clock() - started;
    this.renderedMs += took;
    this.maxRenderMs = Math.max(this.maxRenderMs, took);
    this.rendered += 1;
    return buffer;
  }
}

export function audioBufferMaker(ctx: BaseAudioContext): MakeBuffer {
  return (samples, sampleRate) => {
    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);
    return buffer;
  };
}
