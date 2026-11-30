// <userData>/endpoint.json

import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ENDPOINT_FILE_NAME, type EndpointInfo } from '@shared/external';

export function endpointPath(userDataDir: string): string {
  return join(userDataDir, ENDPOINT_FILE_NAME);
}

// Write the file (temp file + rename, so the hook never reads half of it).
export function writeEndpointFile(path: string, info: EndpointInfo): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(info), { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(temp, 0o600);
  } catch {
    // not supported on every file system
  }
  renameSync(temp, path);
}

// Delete the file (quiet if it is already gone).
export function removeEndpointFile(path: string): void {
  rmSync(path, { force: true });
}
