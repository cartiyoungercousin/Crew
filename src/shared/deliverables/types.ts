// the groups the filter offers.
export const DELIVERABLE_KINDS = ['report', 'document', 'image', 'video', 'audio', 'data'] as const;
export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number];

export const KIND_LABEL: Readonly<Record<DeliverableKind, string>> = {
  report: 'Reports',
  document: 'Documents',
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
  data: 'Data',
};

// The singular, for a chip on one item.
export const KIND_NAME: Readonly<Record<DeliverableKind, string>> = {
  report: 'Report',
  document: 'Document',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  data: 'Data',
};

export const VIEWER_KINDS = [
  'markdown',
  'text',
  'image',
  'video',
  'audio',
  'pdf',
  'html',
  'csv',
  'json',
  'external',
] as const;
export type ViewerKind = (typeof VIEWER_KINDS)[number];

// Where an item came from: a file the agent wrote, or a reply Crew kept as a Markdown snapshot.
export type DeliverableSource = 'file' | 'reply';

export type DeliverableReason =
  'output-folder' | 'output-name' | 'new-file' | 'media' | 'owner' | 'reply';

export interface DeliverableItem {
  id: string;
  source: DeliverableSource;
  kind: DeliverableKind;
  viewer: ViewerKind;
  ext: string;
  title: string;
  name: string;
  // Where it is, relative to its project folder (a saved reply: its snapshot name). Always with
  // "/".
  relPath: string;
  path: string;
  agentId: string;
  agentName: string;
  engine: string;
  roomId: string | null;
  project: string;
  turnId: string;
  size: number;
  excerpt: string;
  prompt: string;
  reason: DeliverableReason;
  createdAt: number;
  /** The last time an agent wrote the file */
  updatedAt: number;
  viewedAt: number | null;
  pinned: boolean;
  hidden: boolean;
  unseen: boolean;
  missing: boolean;
}

export interface DeliverableList {
  items: DeliverableItem[];
  unseen: number;
}

export const EMPTY_LIST: DeliverableList = { items: [], unseen: 0 };

export type DeliverableView =
  | {
      ok: true;
      mode: 'text';
      text: string;
      /** Only the first part was read (the file is bigger than the viewer takes) */
      truncated: boolean;
      size: number;
      mtime: number;
    }
  | {
      ok: true;
      mode: 'url';
      url: string;
      size: number;
      mtime: number;
    }
  | { ok: true; mode: 'external'; size: number; mtime: number }
  | { ok: false; code: 'missing' | 'blocked' | 'unreadable' | 'unknown' };

export type DeliverableResult = { ok: true; item?: DeliverableItem } | { ok: false; error: string };
