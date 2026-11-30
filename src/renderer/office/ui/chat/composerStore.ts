import { useSyncExternalStore } from 'react';
import { formatBytes, isImageName, type AttachmentRef } from '@shared/attachments';
import type { StageAttachmentItem } from '@shared/ipc';
import { chipFromRef, planAdd, type DraftFile } from './composerModel';

export type FileSource =
  | { kind: 'path'; path: string }
  | { kind: 'bytes'; data: Uint8Array }
  | { kind: 'staged'; ref: AttachmentRef };

export interface PendingFile extends DraftFile {
  source: FileSource;
  thumb: string | null;
}

export interface Draft {
  text: string;
  files: readonly PendingFile[];
  notice: string | null;
}

const EMPTY: Draft = { text: '', files: [], notice: null };

const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
let counter = 0;

function put(agentId: string, draft: Draft): void {
  if (draft.text === '' && draft.files.length === 0 && draft.notice === null)
    drafts.delete(agentId);
  else drafts.set(agentId, draft);
  for (const listener of listeners) listener();
}

export const getDraft = (agentId: string): Draft => drafts.get(agentId) ?? EMPTY;

export function useDraft(agentId: string): Draft {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => getDraft(agentId),
  );
}

export function setDraftText(agentId: string, text: string): void {
  const draft = getDraft(agentId);
  if (draft.text === text) return;
  put(agentId, { ...draft, text, notice: null });
}

export function seedDraftText(agentId: string, text: string): void {
  if (text === '' || getDraft(agentId).text !== '') return;
  drafts.set(agentId, { ...getDraft(agentId), text });
}

export function replaceTextWithNotice(agentId: string, notice: string): void {
  put(agentId, { ...getDraft(agentId), text: '', notice });
}

export function dismissNotice(agentId: string): void {
  const draft = getDraft(agentId);
  if (draft.notice !== null) put(agentId, { ...draft, notice: null });
}

const thumbOf = (file: File, name: string): string | null => {
  if (!isImageName(name) && !file.type.startsWith('image/')) return null;
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
};

export async function addFiles(agentId: string, files: readonly File[]): Promise<void> {
  if (files.length === 0) return;
  const incoming = files.map((file) => {
    const path = window.crew.getPathForFile(file);
    const name = file.name || 'pasted-file';
    return {
      file,
      path,
      name,
      size: file.size,
      key: path ? `p:${path}:${file.size}` : `b:${name}:${file.size}:${file.lastModified}`,
    };
  });
  const plan = planAdd(getDraft(agentId).files, incoming);
  const added: PendingFile[] = [];
  for (const index of plan.add) {
    const item = incoming[index]!;
    let source: FileSource;
    if (item.path) source = { kind: 'path', path: item.path };
    else source = { kind: 'bytes', data: new Uint8Array(await item.file.arrayBuffer()) };
    added.push({
      id: `f${++counter}`,
      name: item.name,
      size: item.size,
      image: isImageName(item.name) || item.file.type.startsWith('image/'),
      key: item.key,
      source,
      thumb: thumbOf(item.file, item.name),
    });
  }
  // (read again: the draft may have changed while a pasted picture's bytes were being read)
  const draft = getDraft(agentId);
  const room = planAdd(draft.files, added);
  const kept = room.add.map((i) => added[i]!);
  for (const file of added) if (!kept.includes(file)) revoke(file);
  put(agentId, {
    ...draft,
    files: [...draft.files, ...kept],
    notice: plan.problem ?? room.problem,
  });
}

function revoke(file: PendingFile): void {
  // an edited message's chip borrows the picture's thumbnail from the chat (sentThumbs): that one
  // stays alive
  if (file.thumb && !isSentThumb(file.thumb)) URL.revokeObjectURL(file.thumb);
}

export function removeFile(agentId: string, fileId: string): void {
  const draft = getDraft(agentId);
  const gone = draft.files.find((f) => f.id === fileId);
  if (!gone) return;
  revoke(gone);
  put(agentId, { ...draft, files: draft.files.filter((f) => f.id !== fileId), notice: null });
}

interface Editing {
  itemId: string;
  body: string;
  saved: Draft;
}
const editings = new Map<string, Editing>();

export const getEditingId = (agentId: string): string | null =>
  editings.get(agentId)?.itemId ?? null;

export function useEditingId(agentId: string): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => getEditingId(agentId),
  );
}

/** Start editing a queued message */
export function beginEdit(
  agentId: string,
  itemId: string,
  body: string,
  refs: readonly AttachmentRef[],
): void {
  const existing = editings.get(agentId);
  const saved = existing ? existing.saved : { ...getDraft(agentId), notice: null };
  // (the chips of an earlier edit go; the saved draft's own chips stay alive)
  if (existing) for (const f of getDraft(agentId).files) revoke(f);
  editings.set(agentId, { itemId, body, saved });
  put(agentId, {
    text: body,
    files: refs.map((ref) => stagedChip(ref)),
    notice: null,
  });
}

// The edit is over (saved, cancelled, or the message left the line): the half-written message comes
// back.
export function endEdit(agentId: string): boolean {
  const editing = editings.get(agentId);
  if (!editing) return false;
  editings.delete(agentId);
  for (const f of getDraft(agentId).files) revoke(f);
  put(agentId, editing.saved);
  return true;
}

export function endEditGone(agentId: string): void {
  const editing = editings.get(agentId);
  if (!editing) return;
  const draft = getDraft(agentId);
  if (draft.text.trim() === '' || draft.text.trim() === editing.body.trim()) {
    endEdit(agentId);
    return;
  }
  editings.delete(agentId);
  const before = editing.saved.text.trimEnd();
  put(agentId, {
    text: before === '' ? draft.text : `${before}\n\n${draft.text}`,
    files: [...editing.saved.files, ...draft.files],
    notice: null,
  });
}

function stagedChip(ref: AttachmentRef): PendingFile {
  return {
    ...chipFromRef(ref, `f${++counter}`),
    source: { kind: 'staged' as const, ref },
    thumb: thumbFor(ref.rel) ?? null,
  };
}

export function setStagedFiles(agentId: string, refs: readonly AttachmentRef[]): void {
  const draft = getDraft(agentId);
  for (const f of draft.files) revoke(f);
  put(agentId, {
    ...draft,
    files: refs.map(stagedChip),
    notice: null,
  });
}

// ---- thumbnails of pictures that were sent

const sentThumbs = new Map<string, string>();
const MAX_SENT_THUMBS = 40;

/** the thumbnail of a picture sent from this window (by its path in the workspace), or undefined */
export const thumbFor = (rel: string): string | undefined => sentThumbs.get(rel);

const isSentThumb = (url: string): boolean => {
  for (const kept of sentThumbs.values()) if (kept === url) return true;
  return false;
};

function rememberThumb(rel: string, url: string): void {
  sentThumbs.delete(rel);
  sentThumbs.set(rel, url);
  while (sentThumbs.size > MAX_SENT_THUMBS) {
    const oldest = sentThumbs.keys().next().value;
    if (oldest === undefined) break;
    const old = sentThumbs.get(oldest);
    sentThumbs.delete(oldest);
    if (old) URL.revokeObjectURL(old);
  }
}

const stagedText = new Map<string, string>();

export type StageOutcome = { ok: true; refs: AttachmentRef[] } | { ok: false; error: string };

export async function stageDraftFiles(agentId: string): Promise<StageOutcome> {
  stagedText.set(agentId, getDraft(agentId).text);
  const files = getDraft(agentId).files;
  if (files.length === 0) return { ok: true, refs: [] };
  const toStage: PendingFile[] = [];
  const items: StageAttachmentItem[] = [];
  for (const f of files) {
    if (f.source.kind === 'path') {
      toStage.push(f);
      items.push({ path: f.source.path });
    } else if (f.source.kind === 'bytes') {
      toStage.push(f);
      items.push({ name: f.name, data: f.source.data });
    }
  }
  if (toStage.length > 0) {
    let result;
    try {
      result = await window.crew.stageAttachments(agentId, items);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Could not attach the files.',
      };
    }
    if (!result.ok) return result;
    const staged = new Map(toStage.map((f, i) => [f.id, result.refs[i]!] as const));
    const draft = getDraft(agentId);
    put(agentId, {
      ...draft,
      files: draft.files.map((f) => {
        const ref = staged.get(f.id);
        return ref ? { ...f, name: ref.name, source: { kind: 'staged' as const, ref } } : f;
      }),
    });
  }
  const refs: AttachmentRef[] = [];
  for (const f of files) {
    const now = getDraft(agentId).files.find((x) => x.id === f.id);
    if (now?.source.kind === 'staged') refs.push(now.source.ref);
  }
  return { ok: true, refs };
}

export function clearAfterSend(
  agentId: string,
  refs: readonly AttachmentRef[],
  sentText?: string,
): void {
  const draft = getDraft(agentId);
  const basis = sentText ?? stagedText.get(agentId);
  stagedText.delete(agentId);
  const keep: PendingFile[] = [];
  for (const file of draft.files) {
    const ref = file.source.kind === 'staged' ? file.source.ref : null;
    if (ref && refs.some((r) => r.rel === ref.rel)) {
      if (file.thumb) rememberThumb(ref.rel, file.thumb);
    } else keep.push(file);
  }
  const wordsStay = basis !== undefined && draft.text.trim() !== basis.trim();
  put(agentId, { text: wordsStay ? draft.text : '', files: keep, notice: null });
}

export function clearDraft(agentId: string): void {
  for (const file of getDraft(agentId).files) revoke(file);
  put(agentId, EMPTY);
}

// What a chip says about its size.
export const sizeText = (file: Pick<DraftFile, 'size'>): string => formatBytes(file.size);
