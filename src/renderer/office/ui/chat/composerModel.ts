// The composer's rules as pure functions (no DOM, no React)

import {
  applyAttachmentCaps,
  problemsText,
  type AttachmentProblem,
  type AttachmentRef,
} from '@shared/attachments';

export interface DraftFile {
  id: string;
  name: string;
  size: number;
  image: boolean;
  key: string;
}

export interface Incoming {
  name: string;
  size: number;
  key: string;
}

export interface AddPlan {
  // Indexes of `incoming` to attach.
  add: number[];
  duplicates: number;
  /** One sentence for whatever was refused, or null */
  problem: string | null;
}

export function planAdd(
  existing: readonly { key: string }[],
  incoming: readonly Incoming[],
): AddPlan {
  const seen = new Set(existing.map((f) => f.key));
  const fresh: { index: number; file: Incoming }[] = [];
  let duplicates = 0;
  incoming.forEach((file, index) => {
    if (seen.has(file.key)) {
      duplicates++;
      return;
    }
    seen.add(file.key);
    fresh.push({ index, file });
  });
  const caps = applyAttachmentCaps(
    existing.length,
    fresh.map((f) => ({ name: f.file.name, size: f.file.size })),
  );
  const problems: { name: string; problem: AttachmentProblem }[] = caps.rejected.map((r) => ({
    name: r.name,
    problem: r.problem,
  }));
  return {
    add: caps.accepted.map((i) => fresh[i]!.index),
    duplicates,
    problem: problemsText(problems),
  };
}

/** The attached references of a message being edited come back as chips (they are already staged */
export function chipFromRef(ref: AttachmentRef, id: string): DraftFile {
  return { id, name: ref.name, size: ref.size, image: ref.image, key: `ref:${ref.rel}` };
}

export function canSubmit(text: string, fileCount: number): boolean {
  return text.trim() !== '' || fileCount > 0;
}

export const COMPOSER_MAX_SHARE = 0.4;

export interface BoxHeight {
  height: number;
  /** is the text taller than that (so the box scrolls)? */
  scrolls: boolean;
}

export function boxHeight(opts: {
  contentHeight: number;
  panelHeight: number;
  min: number;
  floor?: number;
}): BoxHeight {
  const cap = Math.max(opts.floor ?? 96, Math.round(opts.panelHeight * COMPOSER_MAX_SHARE));
  const wanted = Math.max(opts.min, Math.ceil(opts.contentHeight));
  return wanted > cap ? { height: cap, scrolls: true } : { height: wanted, scrolls: false };
}

export function placeholderFor(name: string, mode: 'send' | 'queue'): string {
  return mode === 'queue' ? `Queue a message for ${name}…` : `Message ${name}…`;
}

// should a paste be taken as files?
export function pasteIsFiles(fileCount: number, text: string): boolean {
  return fileCount > 0 && text === '';
}
