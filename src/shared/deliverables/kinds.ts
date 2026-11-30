// What kinds of files are deliverables, and how each one is shown.

import type { DeliverableKind, ViewerKind } from './types';

export interface FileType {
  kind: DeliverableKind;
  viewer: ViewerKind;
  mime: string;
  served: boolean;
  textual: boolean;
}

const T = (
  kind: DeliverableKind,
  viewer: ViewerKind,
  mime: string,
  served: boolean,
  textual = false,
): FileType => ({ kind, viewer, mime, served, textual });

export const FILE_TYPES: Readonly<Record<string, FileType>> = {
  md: T('document', 'markdown', 'text/markdown; charset=utf-8', false, true),
  markdown: T('document', 'markdown', 'text/markdown; charset=utf-8', false, true),
  txt: T('document', 'text', 'text/plain; charset=utf-8', false, true),
  pdf: T('document', 'pdf', 'application/pdf', true),
  html: T('document', 'html', 'text/html; charset=utf-8', true, true),
  htm: T('document', 'html', 'text/html; charset=utf-8', true, true),
  csv: T('data', 'csv', 'text/csv; charset=utf-8', false, true),
  json: T('data', 'json', 'application/json; charset=utf-8', false, true),
  docx: T('document', 'external', 'application/octet-stream', false),
  pptx: T('document', 'external', 'application/octet-stream', false),
  xlsx: T('data', 'external', 'application/octet-stream', false),
  png: T('image', 'image', 'image/png', true),
  jpg: T('image', 'image', 'image/jpeg', true),
  jpeg: T('image', 'image', 'image/jpeg', true),
  webp: T('image', 'image', 'image/webp', true),
  gif: T('image', 'image', 'image/gif', true),
  svg: T('image', 'image', 'image/svg+xml', true),
  mp4: T('video', 'video', 'video/mp4', true),
  m4v: T('video', 'video', 'video/mp4', true),
  webm: T('video', 'video', 'video/webm', true),
  mov: T('video', 'video', 'video/quicktime', true),
  mp3: T('audio', 'audio', 'audio/mpeg', true),
  wav: T('audio', 'audio', 'audio/wav', true),
  ogg: T('audio', 'audio', 'audio/ogg', true),
  m4a: T('audio', 'audio', 'audio/mp4', true),
};

// The extension of a file name, lower case, without the dot ("" when there is none).
export function extOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot <= 0 || dot === base.length - 1 ? '' : base.slice(dot + 1).toLowerCase();
}

// The base name of a path with "/" or "\".
export function nameOf(path: string): string {
  const clean = path.replace(/[\\/]+$/, '');
  return clean.slice(Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\')) + 1);
}

export function fileTypeOf(name: string): FileType | null {
  const ext = extOf(name);
  return ext !== '' && Object.hasOwn(FILE_TYPES, ext) ? (FILE_TYPES[ext] ?? null) : null;
}

export function isTextViewer(viewer: ViewerKind): boolean {
  return viewer === 'markdown' || viewer === 'text' || viewer === 'csv' || viewer === 'json';
}

export const MAX_TEXT_BYTES = 2 * 1024 * 1024;
export const EXCERPT_CHARS = 360;
