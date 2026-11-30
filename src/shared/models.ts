// The models each engine offers in a picker, in one place

import type { EngineKind } from './engines';

export interface ModelChoice {
  id: string;
  /** "Opus 5.5", "Latest Opus" */
  label: string;
  /** A pinned version, or an alias that follows the family's newest release */
  kind: 'version' | 'alias';
}

export interface ModelFamily {
  name: string;
  choices: readonly ModelChoice[];
}

function family(name: string, version: string, versionId: string, alias: string): ModelFamily {
  return {
    name,
    choices: [
      { id: versionId, label: `${name} ${version}`, kind: 'version' },
      { id: alias, label: `Latest ${name}`, kind: 'alias' },
    ],
  };
}

/** The model families each engine offers, most capable first. Empty = default and a typed name only. */
export const ENGINE_MODELS: Record<EngineKind, readonly ModelFamily[]> = {
  'claude-cli': [
    family('Fable', '5.2', 'claude-fable-5-2', 'fable'),
    family('Opus', '5.5', 'claude-opus-5-5', 'opus'),
    family('Sonnet', '5.5', 'claude-sonnet-5-5', 'sonnet'),
    family('Haiku', '5.5', 'claude-haiku-5-5', 'haiku'),
  ],
  'codex-cli': [],
};

/** The families an engine offers (none for the practice agent and anything unknown) */
export function modelFamilies(engine: EngineKind | null): readonly ModelFamily[] {
  return engine ? ENGINE_MODELS[engine] : [];
}

/** Every listed choice of an engine, in menu order */
export function modelChoices(engine: EngineKind | null): ModelChoice[] {
  return modelFamilies(engine).flatMap((f) => f.choices);
}

export function isListedModel(engine: EngineKind | null, id: string): boolean {
  return modelChoices(engine).some((c) => c.id === id);
}

// The default's name in a menu: "Default", with whose choice it is in `defaultModelNote`.
export const DEFAULT_MODEL_NAME = 'Default';

export function defaultModelNote(engineLabel: string): string {
  return `${engineLabel}'s choice`;
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function modelLabel(id: string): string {
  const trimmed = id.trim();
  for (const engine of Object.keys(ENGINE_MODELS) as EngineKind[]) {
    const listed = modelChoices(engine).find((c) => c.id === trimmed);
    if (listed) return listed.label;
  }
  const full = trimmed.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[1m\])?$/i);
  if (full) {
    const [, fam, major, minor, large] = full;
    return `${titleCase(fam ?? '')} ${major}${minor ? `.${minor}` : ''}${large ? ' (1M)' : ''}`;
  }
  const alias = trimmed.match(/^(fable|opus|sonnet|haiku)(\[1m\])?$/i);
  if (alias) return `Latest ${titleCase(alias[1] ?? '')}${alias[2] ? ' (1M)' : ''}`;
  return trimmed;
}

export function modelShortLabel(id: string): string {
  const label = modelLabel(id);
  return label.startsWith('Latest ') ? label.slice('Latest '.length) : label;
}

export function modelChipParts(
  chosen: string | null,
  used: string | null | undefined,
  options: { short?: boolean } = {},
): { main: string; used: string | null } {
  const ran = used && used !== '<synthetic>' ? modelLabel(used) : null;
  if (options.short && chosen !== null) {
    const family = modelShortLabel(chosen);
    const alias = family !== modelLabel(chosen);
    if (alias && ran?.startsWith(`${family} `)) return { main: ran, used: null };
    return { main: family, used: ran && ran !== family ? ran : null };
  }
  const main = chosen ? modelLabel(chosen) : DEFAULT_MODEL_NAME;
  return { main, used: ran && ran !== main ? ran : null };
}

export function modelNamesEngine(engine: EngineKind | null, label: string): boolean {
  return modelFamilies(engine).some((f) => label === f.name || label.startsWith(`${f.name} `));
}

export function modelDescription(chosen: string | null, engineLabel: string): string {
  if (!chosen) return `${engineLabel}'s default`;
  const label = modelLabel(chosen);
  return label === chosen ? chosen : `${label} (${chosen})`;
}
