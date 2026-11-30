// Why a file cannot become a character, in words the user can act on.

export type ModelErrorCode =
  | 'unsupported-format'
  | 'not-a-model'
  | 'truncated'
  | 'too-big'
  | 'bad-json'
  | 'old-gltf'
  | 'draco'
  | 'ktx2'
  | 'external'
  | 'unsafe-path'
  | 'no-skeleton'
  | 'not-humanoid'
  | 'no-animal'
  | 'too-detailed'
  | 'huge-texture'
  | 'too-complex'
  | 'too-many'
  | 'not-found'
  | 'bad-request'
  | 'save-failed';

export class ModelError extends Error {
  constructor(
    readonly code: ModelErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ModelError';
  }
}

const mb = (bytes: number): string => `${Math.ceil(bytes / 1048576)} MB`;

/** The friendly text for each failure. `detail` is the specific part (a size, a list of bones). */
export const MODEL_ERRORS = {
  unsupportedFormat: (ext: string): string =>
    ext === 'fbx' || ext === 'obj' || ext === 'dae' || ext === 'blend' || ext === 'pmx'
      ? `Crew reads .vrm, .glb and .gltf files, not .${ext}. Open it in Blender (free) and export it as glTF Binary (.glb), then add that.`
      : ext === 'zip' || ext === 'rar' || ext === '7z'
        ? 'That is an archive. Unpack it first, then add the .vrm or .glb inside.'
        : 'Crew reads .vrm (VRoid Studio, VRoid Hub), .glb and .gltf character files.',
  notAModel: 'This file is not a 3D model Crew can read. It should be a .vrm, .glb or .gltf file.',
  truncated: 'This file looks cut off (a download that did not finish?). Try downloading it again.',
  tooBig: (bytes: number, limit: number): string =>
    `This file is ${mb(bytes)}; the limit is ${mb(limit)}. Export a lighter version (smaller textures, fewer triangles) and try again.`,
  badJson: 'The model’s description inside this file is damaged, so it cannot be read.',
  oldGltf: 'This is a glTF 1.0 file, which is very old. Open it in Blender and export it as .glb.',
  draco:
    'This file uses Draco compression, which Crew cannot read yet. Re-export it without compression (in Blender: glTF export, Compression off) and try again.',
  ktx2: 'This file stores its textures as KTX2/Basis, which Crew cannot read yet. Re-export it with PNG or JPEG textures and try again.',
  external: (what: string): string =>
    `This .gltf needs a file that is not next to it (${what}). Put the whole folder together, or export it as one .glb.`,
  unsafePath:
    'This .gltf points at files outside its own folder, so Crew will not read it. Export it as one .glb instead.',
  noSkeleton:
    'This file has no skeleton, so it can’t walk or sit. Try a VRM from VRoid Studio, or a rigged character from Mixamo.',
  notHumanoid: (missing: readonly string[]): string =>
    `Crew could not find the bones of a person in this skeleton (missing: ${missing.join(', ')}). Rename the bones the way Mixamo or VRM does, or try a VRM from VRoid Studio.`,
  noAnimal: (why: string): string =>
    `This looks like an animal, but Crew could not work out its four legs and head (${why}). Animals need a skeleton with a head and four legs standing on the ground.`,
  tooDetailed: (triangles: number, limit: number): string =>
    `This model has ${Math.round(triangles / 1000)} k triangles; the limit is ${Math.round(limit / 1000)} k. Reduce it in Blender (Decimate) or pick a lighter version.`,
  hugeTexture: (side: number): string =>
    `One texture is ${side} pixels wide, which is more than Crew will decode. Shrink the textures to 4096 or less and try again.`,
  tooComplex: 'This model has far more parts than a character needs, so Crew cannot take it.',
  tooMany: (limit: number): string =>
    `You already have ${limit} characters of your own. Remove one in Settings, then add this.`,
  notFound: 'That character is not there any more.',
  badRequest: 'That request did not make sense.',
  saveFailed: 'Crew could not save the character on this computer. Check that the disk has room.',
} as const;
