// The plain words the "Add character" dialog and Settings use for a character the user brought in

import type { CustomKind } from '@shared/customCharacter/analyze';
import type { CharacterDef } from '@shared/character';
import { CUSTOM_LIMITS } from '@shared/customCharacter/limits';
import type { ImportReport } from '@shared/customCharacter/types';

export const KIND_LABEL: Record<CustomKind, string> = {
  vrm: 'VRM character',
  humanoid: 'Person',
  animal: 'Animal',
};

export function kindOfDef(def: Pick<CharacterDef, 'rig'>): CustomKind {
  return def.rig === 'vrm' ? 'vrm' : def.rig === 'quadruped' ? 'animal' : 'humanoid';
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(bytes >= 10 * 1048576 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatTriangles(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)} k triangles` : `${n} triangles`;
}

// The one-line summary under a character's name: "Person · 31 k triangles · 1.4 MB".
export function summaryLine(kind: CustomKind, triangles: number, fileBytes: number): string {
  return [KIND_LABEL[kind], formatTriangles(triangles), formatBytes(fileBytes)].join(' · ');
}

export function foundLine(
  report: Pick<ImportReport, 'kind' | 'method' | 'unmapped' | 'vrmVersion'>,
): string {
  if (report.kind === 'vrm')
    return `Skeleton read from the VRM ${report.vrmVersion === '0' ? '0.x' : '1.0'} file.`;
  const how = report.method === 'names' ? 'bone names' : 'bone names and the shape of the skeleton';
  const extra = report.unmapped.length;
  const note =
    extra > 0
      ? ` ${extra} extra bone${extra === 1 ? '' : 's'} (hair, clothes, helpers) ${extra === 1 ? 'stays' : 'stay'} still.`
      : '';
  return `${report.kind === 'animal' ? 'Head and four legs' : 'Body'} found from ${how}.${note}`;
}

export const percent = (factor: number): string => `${Math.round(factor * 100)}%`;

export const HEIGHT_RANGE = {
  min: CUSTOM_LIMITS.minScale,
  max: CUSTOM_LIMITS.maxScale,
  step: 0.01,
} as const;

/** The scale a character starts at */
export function baseScaleOf(def: Pick<CharacterDef, 'rig'>): number {
  return def.rig === 'quadruped' ? 0.5 : 1;
}

export function factorOf(def: Pick<CharacterDef, 'rig' | 'scale'>): number {
  return Math.min(HEIGHT_RANGE.max, Math.max(HEIGHT_RANGE.min, def.scale / baseScaleOf(def)));
}

export function scaleFor(def: Pick<CharacterDef, 'rig'>, factor: number): number {
  return Math.round(baseScaleOf(def) * factor * 1000) / 1000;
}

export function fileLabel(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  return name.length > 48 ? `${name.slice(0, 45)}…` : name;
}

/** who wears a character: "Atlas", "Atlas and Scout", "Atlas, Scout and 2 more" */
export function wornBy(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0] as string;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}
