export type OpenFolderResult = { ok: true } | { ok: false; error: string };

export interface OpenFolderDeps {
  ensureDir: (dir: string) => void;
  // shell.openPath: resolves to "" on success, else an error text.
  openPath: (dir: string) => Promise<string>;
}

export async function openFolder(dir: string, deps: OpenFolderDeps): Promise<OpenFolderResult> {
  try {
    deps.ensureDir(dir);
    const failure = await deps.openPath(dir);
    return failure ? { ok: false, error: failure } : { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
