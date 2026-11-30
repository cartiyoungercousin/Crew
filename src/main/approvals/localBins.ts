// Is a program already installed in the project?

import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function localBinLookup(workspace: string): (name: string) => boolean {
  return (name) => {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || workspace === '') return false;
    const bin = join(workspace, 'node_modules', '.bin', name);
    try {
      return existsSync(bin) || existsSync(`${bin}.cmd`);
    } catch {
      return false;
    }
  };
}
