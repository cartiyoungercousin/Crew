import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { validateCharacterDef } from '@shared/character';
import { analyzeModel } from '@shared/customCharacter/analyze';
import { prettyName } from '@shared/customCharacter/boneNames';
import {
  applyCustomPatch,
  buildCustomDef,
  cleanName,
  makeCharacterId,
  type CustomPatch,
} from '@shared/customCharacter/buildDef';
import {
  looksLikeGltfText,
  packGltf,
  parseGlb,
  parseGltfText,
} from '@shared/customCharacter/gltfContainer';
import { CUSTOM_LIMITS, extensionOf, isImportExtension } from '@shared/customCharacter/limits';
import { ModelError, MODEL_ERRORS, type ModelErrorCode } from '@shared/customCharacter/modelError';
import type {
  CustomEditResult,
  ImportReport,
  ImportResult,
  RemoveCustomResult,
} from '@shared/customCharacter/types';

const ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export function isCharacterId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

function fail(error: unknown): { ok: false; code: ModelErrorCode; error: string } {
  if (error instanceof ModelError) return { ok: false, code: error.code, error: error.message };
  return { ok: false, code: 'save-failed', error: MODEL_ERRORS.saveFailed };
}

export interface SourceFile {
  bytes: Uint8Array;
  // The file's own name (never its folder).
  name: string;
}

export async function readModelSource(path: string): Promise<SourceFile> {
  if (typeof path !== 'string' || path.length === 0 || path.length > 4096 || path.includes('\0')) {
    throw new ModelError('bad-request', MODEL_ERRORS.badRequest);
  }
  const name = basename(path);
  const ext = extensionOf(name);
  if (!isImportExtension(ext))
    throw new ModelError('unsupported-format', MODEL_ERRORS.unsupportedFormat(ext));
  let info;
  try {
    info = await stat(path);
  } catch {
    throw new ModelError('not-found', MODEL_ERRORS.notFound);
  }
  if (!info.isFile()) throw new ModelError('not-a-model', MODEL_ERRORS.notAModel);
  if (info.size > CUSTOM_LIMITS.maxFileBytes) {
    throw new ModelError('too-big', MODEL_ERRORS.tooBig(info.size, CUSTOM_LIMITS.maxFileBytes));
  }
  const buffer = await readFile(path);
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (ext === 'gltf') return { bytes: await packGltfFile(path, bytes), name };
  if (looksLikeGltfText(bytes)) {
    // A .glb that is really glTF text: pack it the same way.
    return { bytes: await packGltfFile(path, bytes), name };
  }
  return { bytes, name };
}

async function packGltfFile(path: string, text: Uint8Array): Promise<Uint8Array> {
  const json = parseGltfText(text);
  const folder = dirname(resolve(path));
  const folderReal = await realpath(folder);
  const cache = new Map<string, Uint8Array>();
  // packGltf is synchronous, so the files it will ask for are read first
  const uris = new Set<string>();
  for (const b of json.buffers ?? [])
    if (typeof b.uri === 'string' && !b.uri.startsWith('data:')) uris.add(b.uri);
  for (const i of json.images ?? [])
    if (typeof i.uri === 'string' && !i.uri.startsWith('data:')) uris.add(i.uri);
  let total = 0;
  for (const uri of uris) {
    const decoded = safeDecode(uri);
    if (decoded === null) throw new ModelError('unsafe-path', MODEL_ERRORS.unsafePath);
    const file = resolve(folder, decoded);
    if (!file.startsWith(folder + sep))
      throw new ModelError('unsafe-path', MODEL_ERRORS.unsafePath);
    let real: string;
    try {
      real = await realpath(file);
    } catch {
      throw new ModelError('external', MODEL_ERRORS.external(uri));
    }
    if (!real.startsWith(folderReal + sep))
      throw new ModelError('unsafe-path', MODEL_ERRORS.unsafePath);
    const info = await stat(real);
    total += info.size;
    if (!info.isFile() || total > CUSTOM_LIMITS.maxFileBytes) {
      throw new ModelError('too-big', MODEL_ERRORS.tooBig(total, CUSTOM_LIMITS.maxFileBytes));
    }
    const data = await readFile(real);
    cache.set(uri, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  return packGltf(json, (uri) => cache.get(uri) ?? null);
}

function safeDecode(uri: string): string | null {
  try {
    return decodeURIComponent(uri);
  } catch {
    return null;
  }
}

function reportOf(analysis: ReturnType<typeof analyzeModel>): ImportReport {
  const human = analysis.humanoid;
  const animal = analysis.animal;
  return {
    kind: analysis.kind,
    fileBytes: analysis.stats.fileBytes,
    triangles: analysis.stats.triangles,
    textures: analysis.stats.textures,
    largestTexture: analysis.stats.largestTexture,
    bones: analysis.stats.bones,
    clips: analysis.stats.clips,
    unmapped: (human?.unmapped ?? animal?.unmapped ?? []).slice(0, 30),
    method: human?.method ?? (animal?.exact ? 'names' : 'shape'),
    warnings: analysis.warnings,
    shrink: analysis.shrink,
    vrmVersion: analysis.vrmVersion,
  };
}

export function listCustomIds(root: string): string[] {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  for (const id of readdirSync(root)) {
    if (!isCharacterId(id)) continue;
    try {
      const file = join(root, id, `${id}.char.json`);
      if (!existsSync(file) || statSync(file).size > 256 * 1024) continue;
      const json = JSON.parse(readFileSync(file, 'utf8')) as { custom?: { source?: unknown } };
      if (json.custom?.source === 'custom') out.push(id);
    } catch {
      // an unreadable folder is not ours
    }
  }
  return out;
}

async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(temp, data);
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export interface ImportDeps {
  random?: () => number;
  now?: () => Date;
}

export async function importCharacter(
  root: string,
  path: string,
  deps: ImportDeps = {},
): Promise<ImportResult> {
  let folder: string | null = null;
  try {
    const source = await readModelSource(path);
    const parts = parseGlb(source.bytes);
    const analysis = analyzeModel(parts, source.name, source.bytes.length);
    if (listCustomIds(root).length >= CUSTOM_LIMITS.maxCharacters) {
      throw new ModelError('too-many', MODEL_ERRORS.tooMany(CUSTOM_LIMITS.maxCharacters));
    }
    const name = cleanName(analysis.name) || 'My character';
    await mkdir(root, { recursive: true });
    const idBase = /[a-z0-9]/i.test(name.normalize('NFKD')) ? name : prettyName(source.name);
    let id = makeCharacterId(idBase, deps.random);
    for (let tries = 0; existsSync(join(root, id)) && tries < 20; tries++)
      id = makeCharacterId(idBase, deps.random);
    if (existsSync(join(root, id))) throw new ModelError('save-failed', MODEL_ERRORS.saveFailed);
    const json = buildCustomDef(analysis, {
      id,
      name,
      credit: analysis.credit,
      original: source.name,
      importedAt: (deps.now?.() ?? new Date()).toISOString(),
      fileBytes: source.bytes.length,
    });
    const checked = validateCharacterDef(json, id);
    if (!checked.ok) throw new ModelError('save-failed', MODEL_ERRORS.saveFailed);
    folder = join(root, id);
    await mkdir(folder, { recursive: false });
    await writeAtomic(join(folder, checked.def.model), source.bytes);
    await writeAtomic(join(folder, `${id}.char.json`), `${JSON.stringify(json, null, 2)}\n`);
    return { ok: true, id, def: json, report: reportOf(analysis) };
  } catch (error) {
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    return fail(error);
  }
}

function customFolder(root: string, id: unknown): string | null {
  if (!isCharacterId(id)) return null;
  const folder = join(root, id);
  if (!resolve(folder).startsWith(resolve(root) + sep)) return null;
  return listCustomIds(root).includes(id) ? folder : null;
}

export async function updateCustomCharacter(
  root: string,
  id: unknown,
  patch: CustomPatch | unknown,
): Promise<CustomEditResult> {
  const folder = customFolder(root, id);
  if (!folder || !isCharacterId(id)) return { ok: false, error: MODEL_ERRORS.notFound };
  try {
    const file = join(folder, `${id}.char.json`);
    const stored = JSON.parse(await readFile(file, 'utf8')) as unknown;
    const result = applyCustomPatch(stored, patch, id);
    if (!result.ok) return result;
    await writeAtomic(file, `${JSON.stringify(result.json, null, 2)}\n`);
    return { ok: true, def: result.json };
  } catch {
    return { ok: false, error: MODEL_ERRORS.saveFailed };
  }
}

export async function replaceCharacterModel(
  root: string,
  id: unknown,
  bytes: unknown,
): Promise<CustomEditResult> {
  const folder = customFolder(root, id);
  if (!folder || !isCharacterId(id)) return { ok: false, error: MODEL_ERRORS.notFound };
  if (!(bytes instanceof Uint8Array)) return { ok: false, error: MODEL_ERRORS.badRequest };
  if (bytes.length > CUSTOM_LIMITS.maxFileBytes) {
    return { ok: false, error: MODEL_ERRORS.tooBig(bytes.length, CUSTOM_LIMITS.maxFileBytes) };
  }
  try {
    const defFile = join(folder, `${id}.char.json`);
    const stored = JSON.parse(await readFile(defFile, 'utf8')) as Record<string, unknown>;
    const checked = validateCharacterDef(stored, id);
    if (!checked.ok || !checked.def.custom) return { ok: false, error: MODEL_ERRORS.notFound };
    const modelPath = join(folder, checked.def.model);
    const before = analyzeModel(
      parseGlb(new Uint8Array(await readFile(modelPath))),
      checked.def.model,
      (await stat(modelPath)).size,
    );
    const after = analyzeModel(parseGlb(bytes), checked.def.model, bytes.length);
    const sameSkeleton =
      before.kind === after.kind &&
      JSON.stringify(before.humanoid?.bones ?? before.animal?.bones) ===
        JSON.stringify(after.humanoid?.bones ?? after.animal?.bones);
    if (!sameSkeleton) return { ok: false, error: MODEL_ERRORS.badRequest };
    const custom = { ...(stored.custom as Record<string, unknown>) };
    const stats = { ...((custom.stats as Record<string, unknown> | undefined) ?? {}) };
    stats.fileBytes = bytes.length;
    stats.shrunk =
      Math.max(0, before.shrink.length - after.shrink.length) +
      (typeof stats.shrunk === 'number' ? stats.shrunk : 0);
    custom.stats = stats;
    const json = { ...stored, custom };
    if (!validateCharacterDef(json, id).ok) return { ok: false, error: MODEL_ERRORS.badRequest };
    await writeAtomic(modelPath, bytes);
    await writeAtomic(defFile, `${JSON.stringify(json, null, 2)}\n`);
    return { ok: true, def: json };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof ModelError ? error.message : MODEL_ERRORS.saveFailed,
    };
  }
}

export async function removeCustomFolder(
  root: string,
  id: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const folder = customFolder(root, id);
  if (!folder) return { ok: false, error: MODEL_ERRORS.notFound };
  try {
    await rm(folder, { recursive: true, force: true });
    return { ok: true };
  } catch {
    return { ok: false, error: MODEL_ERRORS.saveFailed };
  }
}

export type { RemoveCustomResult };
