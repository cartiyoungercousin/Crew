export interface DevFolderPicker {
  next(): string | null | undefined;
}

export function createDevFolderPicker(
  env: Readonly<Record<string, string | undefined>>,
  isPackaged: boolean,
): DevFolderPicker {
  const raw = env['CREW_DEV_PICK_FOLDERS'];
  if (isPackaged || raw === undefined || raw.trim() === '') return { next: () => undefined };
  const queue = raw
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p !== '');
  return { next: () => queue.shift() ?? null };
}
