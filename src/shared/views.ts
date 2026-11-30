import type { UiMode } from './uiMode';

// Every view id, in the order the switcher draws them.
export const VIEW_IDS = ['office', 'board', 'chats', 'deliverables', 'dashboard'] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export interface ViewDef {
  id: ViewId;
  label: string;
  hint: string;
  modes: readonly UiMode[];
  scope: boolean;
  /** Words the palette also answers to */
  keywords: readonly string[];
}

export const VIEW_DEFS: Readonly<Record<ViewId, ViewDef>> = {
  office: {
    id: 'office',
    label: 'Office',
    hint: 'The 3D office: watch your agents and click them to chat',
    modes: ['crew'],
    scope: false,
    keywords: ['room', '3d', 'characters', 'home'],
  },
  board: {
    id: 'board',
    label: 'Board',
    hint: 'All the work of a project as cards in columns: queued, working, needs you, review, done',
    modes: ['crew', 'pro'],
    scope: true,
    keywords: ['kanban', 'cards', 'work', 'queue', 'columns', 'tasks'],
  },
  chats: {
    id: 'chats',
    label: 'Chats',
    hint: 'Every agent side by side: watch and talk to all of them without switching',
    modes: ['crew', 'pro'],
    scope: true,
    keywords: ['chat', 'talk', 'messages', 'tiles', 'conversations', 'agents', 'side by side'],
  },
  deliverables: {
    id: 'deliverables',
    label: 'Deliverables',
    hint: 'What your agents made: reports, pictures, video, PDFs and tables, to open and read in one place',
    modes: ['crew', 'pro'],
    scope: true,
    keywords: [
      'reports',
      'summary',
      'images',
      'video',
      'files',
      'output',
      'gallery',
      'documents',
      'pdf',
    ],
  },
  dashboard: {
    id: 'dashboard',
    label: 'Dashboard',
    hint: 'Every agent in every project: a table, the updates log and charts',
    modes: ['crew', 'pro'],
    scope: true,
    keywords: ['list', 'modules', 'updates', 'overview', 'metrics', 'agents', 'table'],
  },
};

export function isViewId(value: unknown): value is ViewId {
  return typeof value === 'string' && (VIEW_IDS as readonly string[]).includes(value);
}

export function viewsFor(mode: UiMode): ViewDef[] {
  return VIEW_IDS.map((id) => VIEW_DEFS[id]).filter((d) => d.modes.includes(mode));
}

export function viewOrDefault(mode: UiMode, remembered: unknown): ViewId {
  const fallback: ViewId = mode === 'pro' ? 'dashboard' : 'office';
  return isViewId(remembered) && VIEW_DEFS[remembered].modes.includes(mode) ? remembered : fallback;
}

// Views that cover the 3D office with a page of their own.
export const isCoverView = (id: ViewId): boolean => id !== 'office';

export function flipTarget(mode: UiMode, current: ViewId): ViewId {
  if (mode === 'pro') return current === 'dashboard' ? 'board' : 'dashboard';
  return current === 'dashboard' ? 'office' : 'dashboard';
}
