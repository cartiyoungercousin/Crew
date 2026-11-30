import type { DeliverableKind } from '../deliverables/types';

/** What the user can ask for */
export const REQUEST_TYPES = [
  'report',
  'document',
  'table',
  'picture',
  'pdf',
  'page',
  'video',
  'other',
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export interface RequestTypeInfo {
  label: string;
  noun: string;
  kinds: readonly DeliverableKind[];
  exts: readonly string[];
  // The extension a file name gets when the user gave none ("" = the agent chooses).
  defaultExt: string;
  formatHint: string;
}

export const REQUEST_INFO: Readonly<Record<RequestType, RequestTypeInfo>> = {
  report: {
    label: 'Report',
    noun: 'a written report',
    kinds: ['report', 'document'],
    exts: [],
    defaultExt: 'md',
    formatHint: 'a Markdown file (.md)',
  },
  document: {
    label: 'Document',
    noun: 'a document',
    kinds: ['document', 'report'],
    exts: [],
    defaultExt: 'md',
    formatHint: 'a Markdown (.md) or text file',
  },
  table: {
    label: 'Table',
    noun: 'a table of data',
    kinds: ['data'],
    exts: [],
    defaultExt: 'csv',
    formatHint: 'a CSV file (.csv)',
  },
  picture: {
    label: 'Picture',
    noun: 'a chart or picture',
    kinds: ['image'],
    exts: [],
    defaultExt: 'png',
    formatHint: 'a PNG picture (.png)',
  },
  pdf: {
    label: 'PDF',
    noun: 'a PDF',
    kinds: ['document'],
    exts: ['pdf'],
    defaultExt: 'pdf',
    formatHint: 'a PDF file (.pdf)',
  },
  page: {
    label: 'Slides or page',
    noun: 'a slide deck or web page',
    kinds: ['document'],
    exts: ['html', 'htm', 'pptx'],
    defaultExt: 'html',
    formatHint: 'a single HTML file (.html) that opens on its own',
  },
  video: {
    label: 'Video',
    noun: 'a video',
    kinds: ['video'],
    exts: [],
    defaultExt: 'mp4',
    formatHint: 'an MP4 video (.mp4)',
  },
  other: {
    label: 'Other',
    noun: 'a file',
    kinds: ['report', 'document', 'image', 'video', 'audio', 'data'],
    exts: [],
    defaultExt: '',
    formatHint: 'whatever format fits',
  },
};

export function isRequestType(value: unknown): value is RequestType {
  return typeof value === 'string' && (REQUEST_TYPES as readonly string[]).includes(value);
}

export type StoredStatus = 'open' | 'delivered' | 'cancelled';

/** what the user sees */
export type RequestStatus = 'requested' | 'in_progress' | 'delivered' | 'overdue' | 'cancelled';

export const STATUS_LABEL: Readonly<Record<RequestStatus, string>> = {
  requested: 'Requested',
  in_progress: 'In progress',
  delivered: 'Delivered',
  overdue: 'Overdue',
  cancelled: 'Cancelled',
};

export const MAX_WHAT = 600;
export const MAX_FILE_NAME = 80;
// A due time further out than this is refused (a typo in the year).
export const MAX_DUE_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

export interface DeliverableRequest {
  id: string;
  roomId: string | null;
  agentId: string;
  /** The assignee's name when it was assigned (an agent that is gone leaves its name here) */
  agentName: string;
  type: RequestType;
  what: string;
  /** The file name the user expects ("" = none given). Always a plain name, no folders. */
  fileName: string;
  /** The due time (ms), or null for none */
  dueAt: number | null;
  status: StoredStatus;
  createdAt: number;
  /** When the message to the agent was sent (a request that was never sent is not kept) */
  sentAt: number | null;
  // the deliverable that met it (its id), when one was linked; null for "marked delivered" by hand
  // without a file.
  deliveredItemId: string | null;
  deliveredAt: number | null;
  /** When the calm "overdue" notice was shown (once) */
  overdueNotifiedAt: number | null;
  updatedAt: number;
}

export interface RequestList {
  requests: DeliverableRequest[];
}
export const EMPTY_REQUESTS: RequestList = { requests: [] };

export type RequestResult =
  { ok: true; request?: DeliverableRequest; instruction?: string } | { ok: false; error: string };
