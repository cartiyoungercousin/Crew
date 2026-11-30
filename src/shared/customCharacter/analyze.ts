import { prettyName } from './boneNames';
import type { GlbParts } from './gltfContainer';
import { inspectModel, type ModelInfo } from './gltfModel';
import { mapHumanoid, mapVrmHumanoid, boneLabel, type HumanoidMap } from './humanoidMap';
import { mapQuadruped, type QuadrupedMap } from './quadrupedMap';
import { CUSTOM_LIMITS, extensionOf, isImportExtension } from './limits';
import { ModelError, MODEL_ERRORS } from './modelError';

export type CustomKind = 'vrm' | 'humanoid' | 'animal';

export interface ShrinkItem {
  image: number;
  width: number;
  height: number;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  alpha: boolean;
}

export interface Analysis {
  kind: CustomKind;
  // The extension the model is stored under: `vrm` for a VRM, `glb` for the rest.
  storedExt: 'vrm' | 'glb';
  name: string;
  credit: string;
  vrmVersion: '0' | '1' | null;
  model: ModelInfo;
  humanoid: HumanoidMap | null;
  animal: QuadrupedMap | null;
  warnings: string[];
  /** Images over the size budget that can be shrunk in place */
  shrink: ShrinkItem[];
  stats: {
    fileBytes: number;
    triangles: number;
    textures: number;
    largestTexture: number;
    bones: number;
    clips: number;
  };
}

function looksAnimal(model: ModelInfo): boolean {
  return model.nodes.some((n) =>
    /\b(tail|paw|hoof|muzzle|snout|whisker)/i.test(n.name.replace(/([a-z])([A-Z])/g, '$1 $2')),
  );
}

export function analyzeModel(parts: GlbParts, fileName: string, fileBytes: number): Analysis {
  const ext = extensionOf(fileName);
  if (!isImportExtension(ext))
    throw new ModelError('unsupported-format', MODEL_ERRORS.unsupportedFormat(ext));
  if (fileBytes > CUSTOM_LIMITS.maxFileBytes) {
    throw new ModelError('too-big', MODEL_ERRORS.tooBig(fileBytes, CUSTOM_LIMITS.maxFileBytes));
  }
  const model = inspectModel(parts);

  // Formats the viewer cannot decode.
  const used = new Set([...model.extensionsUsed, ...model.extensionsRequired]);
  if (used.has('KHR_draco_mesh_compression')) throw new ModelError('draco', MODEL_ERRORS.draco);
  if (used.has('KHR_texture_basisu') || model.images.some((i) => i.header?.mime === 'image/ktx2')) {
    throw new ModelError('ktx2', MODEL_ERRORS.ktx2);
  }

  // Budgets.
  if (
    model.nodes.length > CUSTOM_LIMITS.maxNodes ||
    model.meshCount > CUSTOM_LIMITS.maxMeshes ||
    model.images.length > CUSTOM_LIMITS.maxImages
  ) {
    throw new ModelError('too-complex', MODEL_ERRORS.tooComplex);
  }
  if (model.triangles > CUSTOM_LIMITS.maxTriangles) {
    throw new ModelError(
      'too-detailed',
      MODEL_ERRORS.tooDetailed(model.triangles, CUSTOM_LIMITS.maxTriangles),
    );
  }
  const largest = Math.max(
    0,
    ...model.images.map((i) => Math.max(i.header?.width ?? 0, i.header?.height ?? 0)),
  );
  if (largest > CUSTOM_LIMITS.hardTextureSide)
    throw new ModelError('huge-texture', MODEL_ERRORS.hugeTexture(largest));

  // A skeleton at all?
  if (model.skinCount === 0 || model.joints.size < 5)
    throw new ModelError('no-skeleton', MODEL_ERRORS.noSkeleton);

  const warnings: string[] = [];
  let kind: CustomKind;
  let humanoid: HumanoidMap | null;
  let animal: QuadrupedMap | null = null;
  if (model.vrm) {
    humanoid = mapVrmHumanoid(model);
    if (!humanoid.ok) {
      throw new ModelError(
        'not-humanoid',
        MODEL_ERRORS.notHumanoid(humanoid.missing.map(boneLabel)),
      );
    }
    kind = 'vrm';
  } else {
    const person = mapHumanoid(model);
    if (person.ok) {
      humanoid = person;
      kind = 'humanoid';
    } else {
      // Not a person: the failed map must not travel on (its three bones would stand in for the
      // animal's).
      humanoid = null;
      const found = mapQuadruped(model);
      if (found.ok) {
        animal = found;
        kind = 'animal';
      } else if (looksAnimal(model)) {
        throw new ModelError('no-animal', MODEL_ERRORS.noAnimal(found.why));
      } else {
        throw new ModelError(
          'not-humanoid',
          MODEL_ERRORS.notHumanoid(person.missing.map(boneLabel)),
        );
      }
    }
  }

  const shrink: ShrinkItem[] = [];
  for (const image of model.images) {
    const h = image.header;
    if (!h || !image.inBin) continue;
    if (Math.max(h.width, h.height) > CUSTOM_LIMITS.maxTextureSide) {
      shrink.push({
        image: image.index,
        width: h.width,
        height: h.height,
        mime: h.mime === 'image/ktx2' ? 'image/png' : h.mime,
        alpha: h.alpha,
      });
    }
  }
  if (shrink.length > 0) {
    warnings.push(
      `${shrink.length} big texture${shrink.length === 1 ? '' : 's'} will be shrunk to ${CUSTOM_LIMITS.maxTextureSide} pixels so the office stays smooth.`,
    );
  }
  if (model.triangles > CUSTOM_LIMITS.warnTriangles) {
    warnings.push(
      `${Math.round(model.triangles / 1000)} k triangles is heavy; several of these at once may slow the office down.`,
    );
  }
  if (humanoid) {
    if (humanoid.swappedSides)
      warnings.push(
        'Left and right were named the wrong way round in this file, so Crew swapped them.',
      );
    if (humanoid.method === 'names+shape')
      warnings.push(
        'Some bones had unusual names; Crew worked them out from the shape of the skeleton.',
      );
    if (kind === 'humanoid' && humanoid.fingerCount === 0)
      warnings.push('No finger bones were found, so the hands will not curl around things.');
    if (kind === 'humanoid' && humanoid.armAngle !== null && humanoid.armAngle > 70) {
      warnings.push(
        'The arms rest at the sides rather than out in a T; Crew adjusts for that, but check the preview.',
      );
    }
  }
  if (animal) {
    if (!animal.clips.walk)
      warnings.push('No walking animation in the file, so Crew animates the legs itself.');
    if (!animal.clips.idle)
      warnings.push(
        'No idle animation in the file, so Crew uses its own standing and sitting poses.',
      );
  }

  const hints = model.hints;
  const name = hints.title || prettyName(fileName);
  const creditParts = [
    hints.title && hints.author
      ? `“${hints.title}” by ${hints.author}`
      : hints.author
        ? `By ${hints.author}`
        : '',
    hints.licence ? `Licence: ${hints.licence}` : '',
    hints.copyright,
    ...(model.vrm?.notes ?? []),
  ].filter((p) => p !== '');
  const credit = creditParts.join('. ').slice(0, CUSTOM_LIMITS.maxCreditLength);

  return {
    kind,
    storedExt: kind === 'vrm' ? 'vrm' : 'glb',
    name: name.slice(0, CUSTOM_LIMITS.maxNameLength),
    credit,
    vrmVersion: model.vrm?.version ?? null,
    model,
    humanoid,
    animal,
    warnings,
    shrink,
    stats: {
      fileBytes,
      triangles: model.triangles,
      textures: model.images.length,
      largestTexture: largest,
      bones: model.joints.size,
      clips: model.clips.length,
    },
  };
}
