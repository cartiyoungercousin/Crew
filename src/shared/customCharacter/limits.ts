// The caps on a character the user brings in (custom characters)

export const CUSTOM_LIMITS = {
  /** Biggest file we copy in */
  maxFileBytes: 60 * 1024 * 1024,
  maxJsonBytes: 12 * 1024 * 1024,
  maxTriangles: 300_000,
  // More than this earns a warning (a VRoid character is 30-70 k).
  warnTriangles: 120_000,
  maxNodes: 6000,
  maxMeshes: 400,
  maxImages: 96,
  maxTextureSide: 2048,
  hardTextureSide: 16384,
  maxCharacters: 40,
  maxNameLength: 40,
  maxCreditLength: 400,
  // bounds of the height slider (`scale` in the definition: 1 = the standard office height).
  minScale: 0.6,
  maxScale: 1.5,
} as const;

export const IMPORT_EXTENSIONS = ['vrm', 'glb', 'gltf'] as const;
export type ImportExtension = (typeof IMPORT_EXTENSIONS)[number];

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isImportExtension(ext: string): ext is ImportExtension {
  return (IMPORT_EXTENSIONS as readonly string[]).includes(ext);
}
