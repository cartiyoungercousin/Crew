// what crosses the IPC boundary for custom characters (the importer in main, the dialogs in the
// renderer).

import type { CustomKind, ShrinkItem } from './analyze';
import type { ModelErrorCode } from './modelError';

export interface ImportReport {
  kind: CustomKind;
  fileBytes: number;
  triangles: number;
  textures: number;
  largestTexture: number;
  bones: number;
  clips: number;
  // Joints of the skeleton that were not used (twist helpers, hair bones...), by name.
  unmapped: string[];
  method: string;
  warnings: string[];
  shrink: ShrinkItem[];
  vrmVersion: '0' | '1' | null;
}

export type ImportResult =
  | { ok: true; id: string; def: unknown; report: ImportReport }
  | { ok: false; code: ModelErrorCode; error: string };

export type CustomEditResult = { ok: true; def: unknown } | { ok: false; error: string };

export type RemoveCustomResult =
  { ok: true; agentsReset: number; avatarReset: boolean } | { ok: false; error: string };

export interface PickedModelFile {
  path: string;
  name: string;
}

export const SHARING_SEAM =
  'custom characters stay on this computer unless the owner opts in, per character';
