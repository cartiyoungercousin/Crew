import { Box3, Group, Vector3, type Object3D } from 'three';
import { EXTRA_BY_ID } from '@shared/home/catalogExtras';
import type { PlacedModel } from '../../../office/scene/environment';
import type { FurnitureDef } from '../../../office/scene/furnitureDefs';
import type { Piece } from './kit';
import { LIVING_MODELS } from './models/living';
import { DECOR_MODELS } from './models/decor';
import { USEFUL_MODELS } from './models/useful';
import { OUTDOOR_MODELS, firePit } from './models/outdoor';
import { MANOR_MODELS } from './models/manor';
import { STUDIO_MODELS } from './models/studio';
import { ARMOURY_MODELS } from './models/armoury';
import { VEHICLE_MODELS } from './models/vehicles';

export interface BuildCtx {
  /** The variant the user picked, or null for the piece's first look */
  variant: string | null;
  swatch(fallback: string): string;
  preview: boolean;
}

export type ModelBuilder = (ctx: BuildCtx) => Piece;

export const MODEL_BUILDERS: Readonly<Record<string, ModelBuilder>> = {
  ...LIVING_MODELS,
  ...DECOR_MODELS,
  ...USEFUL_MODELS,
  ...OUTDOOR_MODELS,
  ...MANOR_MODELS,
  ...STUDIO_MODELS,
  ...ARMOURY_MODELS,
  ...VEHICLE_MODELS,
};

const HOUSE_BUILDERS: Readonly<Record<string, ModelBuilder>> = { firePit };

export function isHouseBuilt(defId: string | null | undefined): boolean {
  return !!defId && defId in HOUSE_BUILDERS;
}

export function isProcedural(defId: string | null | undefined): boolean {
  return !!defId && defId in MODEL_BUILDERS;
}

export function buildCtx(defId: string, variant: string | null, preview = false): BuildCtx {
  const variants = EXTRA_BY_ID.get(defId)?.variants ?? [];
  const picked = variants.find((v) => v[0] === variant) ?? variants[0];
  return {
    variant: picked?.[0] ?? null,
    swatch: (fallback) => picked?.[2] ?? fallback,
    preview,
  };
}

/** The bare model group of a procedural piece (origin at the bottom centre, front +z), or null */
export function buildProcedural(
  defId: string,
  variant: string | null,
  preview = false,
): Group | null {
  const make = MODEL_BUILDERS[defId] ?? HOUSE_BUILDERS[defId];
  if (!make) return null;
  const piece = make(buildCtx(defId, variant, preview));
  piece.group.name = `Proc:${defId}`;
  return piece.group;
}

export function makeProcedural(def: FurnitureDef, variant: string | null): PlacedModel | null {
  const root = buildProcedural(def.id, variant);
  if (!root) return null;
  const group = new Group();
  group.name = `Def:${def.id}`;
  group.add(root);
  root.updateMatrixWorld(true);
  const size = new Box3().setFromObject(root).getSize(new Vector3());
  const anchors: Record<string, Object3D> = {};
  return { def, group, root, anchors, size };
}
