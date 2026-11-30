import { copyFile, lstat, mkdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  ATTACHMENTS_DIR,
  MAX_ATTACHMENTS,
  applyAttachmentCaps,
  isImageName,
  isReferenceSafe,
  problemText,
  safeFileName,
  type AttachmentRef,
} from '@shared/attachments';

export type StageItem =
  { kind: 'path'; path: string } | { kind: 'bytes'; name: string; data: Uint8Array };

export type StageResult = { ok: true; refs: AttachmentRef[] } | { ok: false; error: string };

export interface StageOptions {
  now?: () => Date;
  // Four hex characters that make a batch folder name unique (injectable for tests).
  random?: () => string;
}

const IGNORE_FILE = `# Crew's copies of files you attached to a chat. Nothing in this folder is meant for git.\n*\n`;

const pad = (n: number): string => String(n).padStart(2, '0');

function batchName(now: Date, random: string): string {
  const day = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${day}-${time}-${random}`;
}

// the path of `file` relative to `dir` with forward slashes, or null when `file` is not inside
// `dir`.
export function relativeInside(dir: string, file: string): string | null {
  const rel = relative(dir, file);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

async function realOr(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

function uniqueName(taken: Set<string>, wanted: string): string {
  const key = (n: string) => n.toLowerCase();
  if (!taken.has(key(wanted))) {
    taken.add(key(wanted));
    return wanted;
  }
  const dot = wanted.lastIndexOf('.');
  const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
  const ext = dot > 0 ? wanted.slice(dot) : '';
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`;
    if (!taken.has(key(candidate))) {
      taken.add(key(candidate));
      return candidate;
    }
  }
}

async function writeIgnoreFile(dir: string): Promise<void> {
  try {
    await writeFile(join(dir, '.gitignore'), IGNORE_FILE, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

async function ensureAttachmentsDir(workspace: string, root: string): Promise<string> {
  const dir = join(workspace, ATTACHMENTS_DIR);
  const elsewhere = `The ${ATTACHMENTS_DIR} folder in this project is a link, so nothing was copied into it.`;
  const found = await lstat(dir).catch(() => null);
  if (found?.isSymbolicLink()) throw new Error(elsewhere);
  await mkdir(dir, { recursive: true });
  if (relativeInside(root, await realpath(dir)) === null) throw new Error(elsewhere);
  await writeIgnoreFile(dir);
  return dir;
}

const fail = (error: string): StageResult => ({ ok: false, error });

export async function stageAttachments(
  workspace: string,
  items: readonly StageItem[],
  options: StageOptions = {},
): Promise<StageResult> {
  if (items.length === 0) return { ok: true, refs: [] };
  if (items.length > MAX_ATTACHMENTS) return fail(problemText('too-many', 'The extra files'));

  const root = await realOr(workspace);
  const refs: AttachmentRef[] = [];
  const taken = new Set<string>();
  let batchDir: string | null = null;
  const now = options.now ?? (() => new Date());
  const random =
    options.random ??
    (() =>
      Math.floor(Math.random() * 0x10000)
        .toString(16)
        .padStart(4, '0'));

  const ensureBatch = async (): Promise<string> => {
    if (batchDir) return batchDir;
    const managed = await ensureAttachmentsDir(workspace, root);
    const made = join(managed, batchName(now(), random()));
    await mkdir(made, { recursive: true });
    await writeIgnoreFile(made);
    batchDir = made;
    return batchDir;
  };

  try {
    for (const item of items) {
      if (item.kind === 'bytes') {
        const name = safeFileName(item.name, 'pasted-file');
        const caps = applyAttachmentCaps(0, [{ name, size: item.data.byteLength }]);
        const refused = caps.rejected[0];
        if (refused) throw new Error(problemText(refused.problem, name));
        const dir = await ensureBatch();
        const finalName = uniqueName(taken, name);
        await writeFile(join(dir, finalName), item.data);
        refs.push({
          rel: `${ATTACHMENTS_DIR}/${basename(dir)}/${finalName}`,
          name: finalName,
          size: item.data.byteLength,
          image: isImageName(finalName),
        });
        continue;
      }

      const source = resolve(item.path);
      const info = await stat(source).catch(() => null);
      const shownName = basename(source);
      if (!info) throw new Error(`${shownName} could not be found.`);
      if (!info.isFile()) throw new Error(problemText('not-a-file', shownName));
      const caps = applyAttachmentCaps(0, [{ name: shownName, size: info.size }]);
      const refused = caps.rejected[0];
      if (refused) throw new Error(problemText(refused.problem, shownName));

      // already in the workspace, and a name every engine can take as it is: reference it where it
      // is
      const real = await realOr(source);
      const inside = relativeInside(root, real);
      if (inside !== null && isReferenceSafe(inside)) {
        refs.push({
          rel: inside,
          name: basename(real),
          size: info.size,
          image: isImageName(real),
        });
        continue;
      }

      // anywhere else (or a name with spaces, commas and so on): a copy under a safe name
      const dir = await ensureBatch();
      const finalName = uniqueName(taken, safeFileName(shownName));
      await copyFile(source, join(dir, finalName));
      refs.push({
        rel: `${ATTACHMENTS_DIR}/${basename(dir)}/${finalName}`,
        name: finalName,
        size: info.size,
        image: isImageName(finalName),
      });
    }
  } catch (error) {
    if (batchDir) await rm(batchDir, { recursive: true, force: true }).catch(() => undefined);
    return fail(error instanceof Error ? error.message : 'Could not attach the files.');
  }
  return { ok: true, refs };
}
