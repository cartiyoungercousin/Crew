import { CLOUD_TERRACE, PRESETS, STAGES, type StageId } from '../theme';
import { actorExtent, validateSurfaces } from '../zones';
import { SEASONS } from '../motion';
import { SPRITES } from '../sprites';
import { actorDataOf } from './actorData';
import { enrich } from './enrich';
import { CODE_SCENES } from './scenes';
import { RARITIES, type VignetteDef, type VignetteFile } from './types';
import auroraFile from './aurora.json';

const files = import.meta.glob(
  [
    './*.json',
    '!./sprites-*.json',
    '!./sprite-colors.json',
    '!./actors.runtime.json',
    '!./aurora.json',
  ],
  {
    eager: true,
    import: 'default',
  },
) as Record<string, VignetteFile>;

function withActorSizes(def: VignetteDef): VignetteDef {
  return {
    ...def,
    actors: def.actors.map((a) => {
      const data = typeof a.model === 'string' ? actorDataOf(a.model) : null;
      return data ? { ...a, size: data.engineSize } : a;
    }),
  };
}

export const CATALOG: readonly VignetteDef[] = [
  ...Object.values(files).flatMap((f) => f.vignettes),
  ...CODE_SCENES,
]
  .map(withActorSizes)
  .map(enrich);

export const AURORA_CATALOG: readonly VignetteDef[] = (auroraFile as unknown as VignetteFile)
  .vignettes;

export function catalogFor(themeId: string): readonly VignetteDef[] {
  return themeId === 'aurora-night' ? [...CATALOG, ...AURORA_CATALOG] : CATALOG;
}

const STRIP: Readonly<Record<StageId, number>> = Object.fromEntries(
  STAGES.map((s) => [s, CLOUD_TERRACE.lanes[s].width / 2]),
) as Record<StageId, number>;

export function validateVignette(def: VignetteDef, ids: ReadonlySet<string> = new Set()): string[] {
  const p: string[] = [];
  const at = (msg: string) => p.push(`${def.id}: ${msg}`);
  if (ids.has(def.id)) at('duplicate id');
  if (!RARITIES.includes(def.rarity)) at(`rarity "${def.rarity}"`);
  if (!STAGES.includes(def.stage)) at(`stage "${def.stage}"`);
  if (!(def.duration > 0 && def.duration <= 600)) at(`duration ${def.duration}`);
  if (def.event !== undefined && def.event !== 'celebrate') at(`event "${def.event}"`);
  if (def.event && def.stage !== 'sky') at('a celebration plays in the sky');
  if (def.event && def.dry)
    at('a celebration is not a dry-day scene: it plays whatever the weather');
  for (const preset of def.presets ?? []) if (!PRESETS.includes(preset)) at(`preset "${preset}"`);
  for (const season of def.seasons ?? []) if (!SEASONS.includes(season)) at(`season "${season}"`);
  const actors = new Set<string>();
  for (const actor of def.actors) {
    if (actors.has(actor.id)) at(`duplicate actor ${actor.id}`);
    actors.add(actor.id);
    const models = Array.isArray(actor.model) ? actor.model : [actor.model];
    if (models.length === 0 || models.some((m) => !m || typeof m !== 'string'))
      at(`actor ${actor.id}: no model`);
    if (actor.stage && !STAGES.includes(actor.stage))
      at(`actor ${actor.id}: stage "${actor.stage}"`);
  }
  // where things may stand (zones.ts)
  p.push(...validateSurfaces(def, STRIP));
  if (def.crossing) {
    const cars = new Set(def.actors.filter((a) => actorExtent(a)?.kind === 'car').map((a) => a.id));
    if (def.crossing.actors.length === 0) at('a crossing names its crossers');
    if (def.crossing.yield.length === 0) at('a crossing names the vehicles that give way');
    for (const id of def.crossing.actors) if (!actors.has(id)) at(`crossing: unknown actor ${id}`);
    for (const id of def.crossing.yield)
      if (!cars.has(id)) at(`crossing: ${id} is not a vehicle of this scene`);
    if (def.rarity !== 'rare') at('a crossing is a rare scene');
  }
  for (const beat of def.beats) {
    if (!(beat.at >= 0 && beat.at <= def.duration))
      at(`beat at ${beat.at} is outside 0..${def.duration}`);
    if ('actor' in beat && !actors.has(beat.actor)) at(`beat names unknown actor ${beat.actor}`);
    if ('spawn' in beat) {
      if (!SPRITES[beat.spawn.sprite]) at(`spawn sprite "${beat.spawn.sprite}"`);
      if (beat.spawn.from.actor && !actors.has(beat.spawn.from.actor))
        at('spawn from unknown actor');
      if (beat.spawn.from.stage && !STAGES.includes(beat.spawn.from.stage))
        at('spawn from unknown stage');
    }
    if ('to' in beat && !(beat.dur > 0)) at('a tween needs a duration');
  }
  return p;
}
