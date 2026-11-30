import type { CutInfo, PlacedModule } from './plan';

export const CUT_HEIGHT = 1.05;
export const FULL_HEIGHT = 3;
export const CUT_SCALE = CUT_HEIGHT / FULL_HEIGHT;
export const INNER_CUT_HEIGHT = 0.7;
export const INNER_CUT_SCALE = INNER_CUT_HEIGHT / FULL_HEIGHT;

export const DIM_ONE_BELOW = 0.8;
export const DIM_DEEPER = 0.62;

export type Focus = number | 'all';
export type WallMode = 'cutaway' | 'up' | 'down';

export interface CutView {
  focus: Focus;
  yawIndex: number;
  wallMode: WallMode;
}

const DIAGONAL = Math.SQRT1_2;
export function cameraDirection(yawIndex: number): { x: number; z: number } {
  const i = ((yawIndex % 4) + 4) % 4;
  switch (i) {
    case 0:
      return { x: DIAGONAL, z: DIAGONAL };
    case 1:
      return { x: -DIAGONAL, z: DIAGONAL };
    case 2:
      return { x: -DIAGONAL, z: -DIAGONAL };
    default:
      return { x: DIAGONAL, z: -DIAGONAL };
  }
}

export function levelVisible(level: number, focus: Focus): boolean {
  if (focus === 'all') return level >= 0;
  if (focus < 0) return level === focus;
  return level >= 0 && level <= focus;
}

// are roofs (and parapets) drawn? Only with the whole house showing.
export function roofsVisible(focus: Focus): boolean {
  return focus === 'all';
}

/** Brightness multiplier of a visible level (levels below the focus are dimmed) */
export function levelBrightness(level: number, focus: Focus): number {
  if (focus === 'all' || focus < 0 || level >= focus) return 1;
  return level === focus - 1 ? DIM_ONE_BELOW : DIM_DEEPER;
}

export function pitOpen(focus: Focus): boolean {
  return focus !== 'all' && focus < 0;
}

export function isCut(cut: CutInfo | undefined, level: number, view: CutView): boolean {
  if (!cut || view.focus === 'all' || level !== view.focus) return false;
  if (view.wallMode === 'up') return false;
  if (view.wallMode === 'down') return true;
  if (!cut.exterior) return true;
  const cam = cameraDirection(view.yawIndex);
  return cut.nx * cam.x + cut.nz * cam.z > 0.05;
}

export function targetCut(m: Pick<PlacedModule, 'cut' | 'level' | 'cls'>, view: CutView): boolean {
  return isCut(m.cut, m.level, view);
}

export function scaleAt(when: PlacedModule['when'], k: number, exterior = true): number {
  const tiny = 0.0001;
  const low = exterior ? CUT_SCALE : INNER_CUT_SCALE;
  switch (when ?? 'always') {
    case 'always':
      return 1 + (low - 1) * k;
    case 'fullOnly':
      return k >= 1 ? tiny : 1 - k * (1 - tiny);
    case 'cutOnly':
      return k <= 0 ? tiny : tiny + (low - tiny) * k;
  }
}

export interface FloorChoice {
  focus: Focus;
  label: string;
  // what the choice hides, for the tooltip.
  note: string;
}

export function floorChoices(
  levels: readonly number[],
  names?: ReadonlyMap<number, string>,
): FloorChoice[] {
  const sorted = [...levels].sort((a, b) => b - a);
  const out: FloorChoice[] = [];
  if (sorted.some((l) => l >= 0))
    out.push({ focus: 'all', label: 'All', note: 'The whole house, roof on' });
  for (const l of sorted) {
    const name = names?.get(l);
    out.push({
      focus: l,
      label: l < 0 ? `B${-l}` : l === 0 ? 'G' : String(l),
      note: `${name ?? (l < 0 ? 'Basement' : l === 0 ? 'Ground floor' : `Level ${l}`)}`,
    });
  }
  return out;
}

export function floorName(level: number): string {
  return level < 0 ? `Basement ${-level}` : level === 0 ? 'Ground floor' : `Floor ${level}`;
}

export function stepFocus(current: Focus, choices: readonly FloorChoice[], dir: 1 | -1): Focus {
  const order = choices.map((c) => c.focus); // top to bottom
  const i = order.findIndex((f) => f === current);
  const at = i < 0 ? order.length - 1 : i;
  // Up the house = earlier in the list
  const next = Math.min(order.length - 1, Math.max(0, at - dir));
  return order[next] ?? current;
}
