import {
  TIER_IDS,
  validateBlueprint,
  type Blueprint,
  type BlueprintValidateOptions,
  type TierId,
} from '../blueprint';
import cottage from './cottage.json';
import house from './house.json';
import villa from './villa.json';
import tower from './tower.json';
import skyscraper from './skyscraper.json';

const RAW: Record<TierId, unknown> = { cottage, house, villa, tower, skyscraper };

export function loadBlueprints(opts: BlueprintValidateOptions = {}): Record<TierId, Blueprint> {
  const out = {} as Record<TierId, Blueprint>;
  for (const tier of TIER_IDS) {
    const r = validateBlueprint(RAW[tier], opts);
    if (!r.ok) {
      throw new Error(
        `Blueprint "${tier}" is invalid: ${r.issues.map((i) => `${i.path} ${i.message}`).join('; ')}`,
      );
    }
    if (r.value.tier !== tier) throw new Error(`Blueprint file for "${tier}" says ${r.value.tier}`);
    out[tier] = r.value;
  }
  return out;
}
