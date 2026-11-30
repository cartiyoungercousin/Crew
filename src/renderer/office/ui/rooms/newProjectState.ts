// Whether the New project dialog is open, and how it was opened

import { useSyncExternalStore } from 'react';

import type { ProjectTemplateId } from '@shared/rooms';

export interface NewProjectOpen {
  existingFolder?: string;
  name?: string;
  template?: ProjectTemplateId;
  parentFolder?: string;
}

let open: NewProjectOpen | null = null;
const listeners = new Set<() => void>();

function set(next: NewProjectOpen | null): void {
  if (next === open) return;
  open = next;
  for (const l of listeners) l();
}

export const openNewProject = (options: NewProjectOpen = {}): void => set(options);
export const closeNewProject = (): void => set(null);

export function useNewProjectOpen(): NewProjectOpen | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
