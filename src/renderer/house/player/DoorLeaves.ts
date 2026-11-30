// The swing doors of the house (Crew House C6)

import { Group, type Object3D } from 'three';
import { rotateY } from '@shared/home/geometry';
import { hasModule, moduleKey } from '../world/moduleIndex';
import type { ModuleLibrary, ModulePart } from '../world/ModuleLibrary';
import type { DoorSpec } from './collisionPlan';
import { leafBox, leafSpan, measureOpening, nominalOpening, type Opening } from './doorFit';
import { OPEN_ANGLE, doorWanted, stepDoor, swingSign } from './doorMotion';

export function leafKeyFor(
  style: string,
  door: Pick<DoorSpec, 'module' | 'exterior'>,
): string | null {
  const interior = moduleKey('interior', door.module === 'd200' ? 'dl200' : 'dl100');
  // the Castle's doors are oak planks with iron straps inside too
  if (style === 'castle' && hasModule(moduleKey('castle', 'doorFront')))
    return moduleKey('castle', 'doorFront');
  if (door.exterior) {
    const own = OWN_FRONT[style];
    if (own && hasModule(moduleKey(style, own))) return moduleKey(style, own);
  }
  return hasModule(interior) ? interior : null;
}

const OWN_FRONT: Readonly<Record<string, string>> = {
  cottage: 'doorFront',
  castle: 'doorFront',
  house: 'doorFront',
  tower: 'doorFront',
  villa: 'doorModern',
};

// Every leaf module a house of this style may need (loaded with the rest of its pieces).
export function leafKeyCandidates(style: string): string[] {
  return [
    moduleKey('interior', 'dl100'),
    moduleKey('interior', 'dl200'),
    moduleKey(style, 'doorFront'),
    moduleKey(style, 'doorModern'),
  ].filter(hasModule);
}

export function isPair(key: string): boolean {
  return key === moduleKey('interior', 'dl200');
}

interface Hinge {
  which: 'single' | 'left' | 'right';
  swing: 1 | -1;
  part: string | null;
}

const SINGLE: readonly Hinge[] = [{ which: 'single', swing: 1, part: null }];
const DOUBLE: readonly Hinge[] = [
  { which: 'left', swing: 1, part: 'leaf_l' },
  { which: 'right', swing: -1, part: 'leaf_r' },
];

interface Leaf {
  spec: DoorSpec;
  group: Group;
  pivots: { pivot: Group; hinge: Hinge }[];
  angle: number;
  sign: 1 | -1;
  open: boolean;
  manual: 'open' | 'closed' | null;
}

export interface Person {
  x: number;
  y: number;
  z: number;
}

export class DoorLeaves {
  readonly group = new Group();
  private readonly leaves = new Map<string, Leaf>();

  constructor(specs: readonly DoorSpec[], lib: ModuleLibrary, style: string) {
    this.group.name = 'DoorLeaves';
    const openings = new Map<string, Opening>();
    const openingOf = (spec: DoorSpec): Opening => {
      const id = spec.key ?? spec.module;
      let o = openings.get(id);
      if (!o) {
        const parts = spec.key ? lib.get(spec.key)?.lods?.[0] : null;
        o = parts ? measureOpening(parts, spec.width) : nominalOpening(spec.width);
        openings.set(id, o);
      }
      return o;
    };
    for (const spec of specs) {
      const key = leafKeyFor(style, spec);
      if (!key || !lib.get(key)) continue;
      const double = spec.module === 'd200';
      const hinges = double ? DOUBLE : SINGLE;
      const mirrored = double && !isPair(key);
      const opening = openingOf(spec);
      const group = new Group();
      group.name = spec.id;
      const pivots: Leaf['pivots'] = [];
      for (const hinge of hinges) {
        const filter =
          hinge.part && !mirrored
            ? (p: ModulePart): boolean => p.path.includes(hinge.part as string)
            : undefined;
        const inner: Object3D | null = lib.standalone(key, filter);
        if (!inner) continue;
        // The leaf is fitted to the opening
        const parts = (lib.get(key)?.lods?.[0] ?? []).filter(filter ?? (() => true));
        const own = leafBox(parts) ?? { x0: -0.43, x1: 0.43, y0: 0, y1: 2.06 };
        const span = leafSpan(opening, hinge.which);
        const right = hinge.which === 'right';
        const pin = right ? span.x1 : span.x0;
        const k = (span.x1 - span.x0) / (own.x1 - own.x0);
        const sy = (span.y1 - span.y0) / (own.y1 - own.y0);
        const pivot = new Group();
        const fit = new Group();
        const flip = right && mirrored;
        const edge = right && !flip ? own.x1 : own.x0;
        fit.scale.set(flip ? -k : k, sy, 1);
        fit.position.set((flip ? k : -k) * edge, span.y0 - own.y0 * sy, 0);
        fit.add(inner);
        pivot.add(fit);
        const o = rotateY(pin, 0, spec.yaw);
        pivot.position.set(spec.x + o.x, spec.y, spec.z + o.z);
        pivot.rotation.y = spec.yaw;
        group.add(pivot);
        pivots.push({ pivot, hinge });
      }
      if (pivots.length === 0) continue;
      this.group.add(group);
      this.leaves.set(spec.id, {
        spec,
        group,
        pivots,
        angle: 0,
        sign: 1,
        open: false,
        manual: null,
      });
    }
  }

  has(id: string): boolean {
    return this.leaves.has(id);
  }

  /** How far open a door is, 0..1 */
  openness(id: string): number {
    return (this.leaves.get(id)?.angle ?? 0) / OPEN_ANGLE;
  }

  /** the user pressed E on a door: toggle it (it stays so until they walk away) */
  toggle(id: string): void {
    const l = this.leaves.get(id);
    if (!l) return;
    l.manual = l.open ? 'closed' : 'open';
  }

  isOpen(id: string): boolean {
    return this.leaves.get(id)?.open ?? false;
  }

  /** The doorways of a level that are drawn (for the interaction list), as specs */
  specs(): DoorSpec[] {
    return [...this.leaves.values()].map((l) => l.spec);
  }

  setVisibility(visible: (spec: DoorSpec) => boolean): void {
    for (const l of this.leaves.values()) l.group.visible = visible(l.spec);
  }

  update(
    dt: number,
    people: readonly Person[],
    reduced: boolean,
    onGate: (id: string, closed: boolean) => void,
  ): boolean {
    let moving = false;
    for (const l of this.leaves.values()) {
      if (!l.group.visible) continue;
      const s = l.spec;
      let nearest: Person | null = null;
      let best = Infinity;
      for (const p of people) {
        if (p.y < s.y - 0.6 || p.y > s.y + 2.8) continue;
        const d = Math.hypot(p.x - s.x, p.z - s.z);
        if (d < best) {
          best = d;
          nearest = p;
        }
      }
      if (l.manual && best > 3.5) l.manual = null;
      let want = doorWanted(l.open, nearest ? best : null);
      if (l.manual === 'open') want = true;
      else if (l.manual === 'closed') want = false;
      if (want && !l.open && nearest) l.sign = swingSign(s, nearest);
      l.open = want;
      const target = want ? OPEN_ANGLE : 0;
      if (l.angle !== target) {
        l.angle = stepDoor(l.angle, target, dt, reduced);
        moving = true;
        for (const { pivot, hinge } of l.pivots) {
          pivot.rotation.y = s.yaw + l.sign * hinge.swing * l.angle;
        }
        onGate(s.id, l.angle < 0.5);
      }
    }
    return moving;
  }

  // put every leaf's gate in its right state (after the collision world was rebuilt).
  syncGates(onGate: (id: string, closed: boolean) => void): void {
    for (const l of this.leaves.values()) onGate(l.spec.id, l.angle < 0.5);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.leaves.clear();
  }
}
