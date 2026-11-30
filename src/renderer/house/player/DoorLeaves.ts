// The swing doors of the house (Crew House C6)

import { Group, type Object3D } from 'three';
import { rotateY } from '@shared/home/geometry';
import { hasModule, moduleKey } from '../world/moduleIndex';
import type { ModuleLibrary, ModulePart } from '../world/ModuleLibrary';
import type { DoorSpec } from './collisionPlan';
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

const SINGLE_EDGE = 0.43;
const SINGLE_WIDTH = 0.86;
const HALF_LEAF = 0.94;

interface Hinge {
  // the hinge pin's x in the door module's frame, and which way this leaf swings (+1 or -1 times
  // the door's sign).
  x: number;
  swing: 1 | -1;
  part: string | null;
}

const SINGLE: readonly Hinge[] = [{ x: -0.43, swing: 1, part: null }];
const DOUBLE: readonly Hinge[] = [
  { x: -0.95, swing: 1, part: 'leaf_l' },
  { x: 0.95, swing: -1, part: 'leaf_r' },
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
    for (const spec of specs) {
      const key = leafKeyFor(style, spec);
      if (!key || !lib.get(key)) continue;
      const double = spec.module === 'd200';
      const hinges = double ? DOUBLE : SINGLE;
      const mirrored = double && !isPair(key);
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
        const pivot = new Group();
        if (mirrored) {
          // the style's one door, hinge edge on the pin, stretched to a half opening and turned
          // about for the right leaf
          const side = new Group();
          inner.position.set(SINGLE_EDGE, 0, 0);
          side.scale.set((hinge.swing * HALF_LEAF) / SINGLE_WIDTH, 1, 1);
          side.add(inner);
          pivot.add(side);
        } else {
          inner.position.set(-hinge.x, 0, 0);
          pivot.add(inner);
        }
        const o = rotateY(hinge.x, 0, spec.yaw);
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

  /** Does this doorway have a leaf (so a closed gate belongs in its opening)? */
  has(id: string): boolean {
    return this.leaves.has(id);
  }

  /** How far open a door is, 0..1 */
  openness(id: string): number {
    return (this.leaves.get(id)?.angle ?? 0) / OPEN_ANGLE;
  }

  toggle(id: string): void {
    const l = this.leaves.get(id);
    if (!l) return;
    l.manual = l.open ? 'closed' : 'open';
  }

  isOpen(id: string): boolean {
    return this.leaves.get(id)?.open ?? false;
  }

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

  syncGates(onGate: (id: string, closed: boolean) => void): void {
    for (const l of this.leaves.values()) onGate(l.spec.id, l.angle < 0.5);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.leaves.clear();
  }
}
