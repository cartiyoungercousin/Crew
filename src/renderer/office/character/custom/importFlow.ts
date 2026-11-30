// the user's "Add character" in one call

import type { CharacterDef } from '@shared/character';
import type { ImportReport } from '@shared/customCharacter/types';
import { ModelError } from '@shared/customCharacter/modelError';
import { fetchBytes } from '../vrmLoad';
import { characterRegistry, type CharacterRegistry } from '../registry';
import { shrinkModelTextures } from './shrinkTextures';

export type ImportStep = 'reading' | 'shrinking' | 'preparing';

export interface ImportProgress {
  step: ImportStep;
  fraction?: number;
  detail?: string;
}

export const IMPORT_STEP_LABELS: Record<ImportStep, string> = {
  reading: 'Reading the file and checking the skeleton',
  shrinking: 'Making big textures lighter',
  preparing: 'Setting up the character',
};

export type ImportOutcome =
  { ok: true; id: string; report: ImportReport; shrunk: number } | { ok: false; error: string };

interface ImportDeps {
  registry: CharacterRegistry;
  fetchModel(url: string): Promise<Uint8Array>;
}

const defaults = (): ImportDeps => ({
  registry: characterRegistry,
  fetchModel: async (url) => new Uint8Array((await fetchBytes(url)).buffer),
});

export async function importCharacterFile(
  path: string,
  onProgress: (progress: ImportProgress) => void,
  deps: ImportDeps = defaults(),
): Promise<ImportOutcome> {
  try {
    onProgress({ step: 'reading' });
    const result = await window.crew.importCharacter(path);
    if (!result.ok) return { ok: false, error: result.error };
    const { id, report } = result;
    let shrunk = 0;
    if (report.shrink.length > 0) {
      onProgress({ step: 'shrinking', fraction: 0 });
      const model = (result.def as Pick<CharacterDef, 'model'>).model;
      try {
        const bytes = await deps.fetchModel(`crew-asset://user/${id}/${model}`);
        const lighter = await shrinkModelTextures(bytes, report.shrink, (done, total) =>
          onProgress({ step: 'shrinking', fraction: total > 0 ? done / total : 1 }),
        );
        if (lighter) {
          const replaced = await window.crew.replaceCharacterModel(id, lighter.bytes);
          if (replaced.ok) shrunk = lighter.shrunk;
        }
      } catch {
        // A model that could not be made lighter is still a working model: keep it as imported
      }
    }
    onProgress({ step: 'preparing' });
    await deps.registry.refresh();
    if (!deps.registry.get(id)) {
      return {
        ok: false,
        error:
          'The character was saved, but Crew could not load it. Remove it and try another file.',
      };
    }
    return { ok: true, id, report, shrunk };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof ModelError
          ? error.message
          : 'Crew could not add that file. Try another one.',
    };
  }
}
