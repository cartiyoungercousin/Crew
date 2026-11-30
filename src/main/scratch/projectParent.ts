// Where the one-box start offers to put a new project

export interface ProjectParentDeps {
  lastParent: () => string;
  documents: () => string;
  isFolder: (path: string) => boolean;
}

export function defaultProjectParent(deps: ProjectParentDeps): string {
  const last = deps.lastParent().trim();
  if (last !== '' && deps.isFolder(last)) return last;
  return deps.documents();
}
