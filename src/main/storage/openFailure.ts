export function openFailureReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const says = (pattern: RegExp): boolean => pattern.test(message) || pattern.test(code);
  if (says(/safety copy/))
    return 'Crew could not make a safety copy before updating your data, so nothing was changed. Check that the disk has free space.';
  if (says(/newer than this app/))
    return 'It was last used by a newer version of Crew. Update Crew to open it.';
  if (says(/SQLITE_NOTADB|SQLITE_CORRUPT|not a database|malformed/i))
    return 'The file is damaged, or it is not a Crew database.';
  if (says(/SQLITE_BUSY|SQLITE_LOCKED|database is locked/i))
    return 'Another program is using the file. Close it and start Crew again.';
  if (says(/SQLITE_FULL|ENOSPC|disk is full/i))
    return 'The disk is full. Free some space and start Crew again.';
  if (says(/SQLITE_CANTOPEN|SQLITE_READONLY|SQLITE_PERM|EACCES|EPERM|readonly|unable to open/i))
    return 'Crew is not allowed to open or change the file.';
  return message;
}

export interface OpenFailureDialog {
  type: 'error';
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: boolean;
}

export interface OpenFailureDeps {
  ask: (dialog: OpenFailureDialog) => number;
  openFolder: () => Promise<unknown>;
}

// Say what happened and where the data is, and open its folder if asked. The caller quits
// afterwards.
export async function reportOpenFailure(
  error: unknown,
  file: string,
  deps: OpenFailureDeps,
): Promise<void> {
  const choice = deps.ask({
    type: 'error',
    title: 'Crew',
    message: 'Crew could not open your data',
    detail: `${openFailureReason(error)}\n\nYour data has not been deleted. It is here:\n${file}`,
    buttons: ['Open data folder', 'Quit'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (choice === 0) await deps.openFolder();
}
