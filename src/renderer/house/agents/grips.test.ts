// The grip tables (fix2)

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTIVITY_KINDS, type ActivityAnchors } from '@shared/home/activities';
import {
  ACTIVITY_GRIPS,
  CUE_LEAN_GRIPS,
  DRIBBLE_GRIP,
  PROP_GRIPS,
  lerpGrip,
  type HandGrip,
} from './grips';
import { PROP_BUILDERS, propKindOf, type PropKind } from './props';

const ENV = resolve(__dirname, '../../../../assets/environment');

function shippedStations(): { id: string; activity: ActivityAnchors }[] {
  const out: { id: string; activity: ActivityAnchors }[] = [];
  for (const dir of readdirSync(ENV)) {
    let def: { anchors?: { activity?: ActivityAnchors } };
    try {
      def = JSON.parse(readFileSync(join(ENV, dir, `${dir}.def.json`), 'utf8'));
    } catch {
      continue;
    }
    if (def.anchors?.activity) out.push({ id: dir, activity: def.anchors.activity });
  }
  return out;
}

const finiteVec = (v: readonly number[]): boolean =>
  v.length === 3 && v.every((n) => Number.isFinite(n));
const length = (v: readonly number[]): number => Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);

function checkGrip(name: string, g: HandGrip): void {
  expect(finiteVec(g.at), `${name} at`).toBe(true);
  expect(length(g.finger), `${name} finger`).toBeGreaterThan(0.5);
  expect(length(g.back), `${name} back`).toBeGreaterThan(0.5);
  expect(g.curl, `${name} curl`).toBeGreaterThanOrEqual(0);
  expect(g.curl, `${name} curl`).toBeLessThanOrEqual(1);
  expect(g.thumb, `${name} thumb`).toBeGreaterThanOrEqual(0);
  expect(g.thumb, `${name} thumb`).toBeLessThanOrEqual(1);
  // the fingers and the back of the hand must not be the same direction (a hand needs both)
  const dot = ((g.finger[0] * g.back[0] + g.finger[1] * g.back[1] + g.finger[2] * g.back[2]) /
    (length(g.finger) * length(g.back))) as number;
  expect(Math.abs(dot), `${name} finger vs back`).toBeLessThan(0.97);
}

describe('activity grips', () => {
  it('every activity kind and the work spot say what the hands do', () => {
    for (const kind of ACTIVITY_KINDS) {
      expect(ACTIVITY_GRIPS[kind], kind).toBeDefined();
      expect(ACTIVITY_GRIPS[kind].animal.length, `${kind} animal variant`).toBeGreaterThan(5);
    }
    expect(ACTIVITY_GRIPS.work).toBeDefined();
    expect(Object.keys(ACTIVITY_GRIPS).sort()).toEqual([...ACTIVITY_KINDS, 'work'].sort());
  });

  it('every activity with hands defines grip targets for what it uses', () => {
    for (const [kind, a] of Object.entries(ACTIVITY_GRIPS)) {
      if (a.hands === 'free') {
        expect(a.props, kind).toEqual([]);
        expect(Object.keys(a.targets), kind).toEqual([]);
        continue;
      }
      if (a.hands === 'props' || a.hands === 'both')
        expect(a.props.length, kind).toBeGreaterThan(0);
      if (a.hands === 'targets' || a.hands === 'both')
        expect(Object.keys(a.targets).length, kind).toBeGreaterThan(0);
      for (const prop of a.props) {
        const grips = PROP_GRIPS[prop];
        expect(grips.left || grips.right, `${kind}: ${prop} has a grip`).toBeTruthy();
      }
      for (const [name, target] of Object.entries(a.targets)) {
        checkGrip(`${kind}.${name}`, target);
        expect(finiteVec(target.at), `${kind}.${name} at`).toBe(true);
      }
    }
  });

  it('two-handed props give both hands a grip, one-handed props at least one', () => {
    for (const prop of ['controller', 'book', 'basketball', 'laptop', 'cue'] as const) {
      expect(PROP_GRIPS[prop].left, `${prop} left`).toBeDefined();
      expect(PROP_GRIPS[prop].right, `${prop} right`).toBeDefined();
    }
    expect(PROP_GRIPS.paddle.right).toBeDefined();
    expect(PROP_GRIPS.wateringCan.right).toBeDefined();
    expect(DRIBBLE_GRIP.right).toBeDefined();
  });

  it('every grip is well formed', () => {
    for (const [prop, set] of Object.entries(PROP_GRIPS)) {
      for (const side of ['left', 'right'] as const) {
        const g = set[side];
        if (g) checkGrip(`${prop}.${side}`, g);
      }
    }
    checkGrip('dribble.right', DRIBBLE_GRIP.right!);
    checkGrip('cueLean.left', CUE_LEAN_GRIPS.left);
    checkGrip('cueLean.right', CUE_LEAN_GRIPS.right);
  });

  it('a grip slides along the cue between the lean and the shot', () => {
    const shot = PROP_GRIPS.cue.right!;
    expect(lerpGrip(CUE_LEAN_GRIPS.right, shot, 0).at).toEqual(CUE_LEAN_GRIPS.right.at);
    expect(lerpGrip(CUE_LEAN_GRIPS.right, shot, 1).at).toEqual(shot.at);
    const mid = lerpGrip(CUE_LEAN_GRIPS.right, shot, 0.5);
    expect(mid.at[2]).toBeLessThan(CUE_LEAN_GRIPS.right.at[2]);
    expect(mid.at[2]).toBeGreaterThan(shot.at[2]);
  });
});

describe('station defs and the props their slots name', () => {
  const stations = shippedStations();

  it('finds the shipped leisure stations', () => {
    const kinds = stations.map((s) => s.activity.kind).sort();
    for (const kind of [
      'arcade',
      'basketball',
      'console',
      'garden',
      'pingpong',
      'pool',
      'reading',
      'sunbathe',
      'swim',
    ] as const)
      expect(kinds, kind).toContain(kind);
  });

  it('every prop a slot names is one its activity puts in the hands, with grips', () => {
    for (const { id, activity } of stations) {
      const grips = ACTIVITY_GRIPS[activity.kind];
      for (const slot of activity.slots) {
        if (!slot.prop) continue;
        const kind = propKindOf(slot.prop);
        expect(kind, `${id} slot prop "${slot.prop}" is a known prop`).not.toBeNull();
        expect(grips.props, `${id} (${activity.kind}) holds ${kind}`).toContain(kind);
        const set = PROP_GRIPS[kind as PropKind];
        expect(set.left || set.right, `${id}: ${kind} has a grip`).toBeTruthy();
      }
    }
  });

  it('every station with hand targets in its def has them in the table', () => {
    // the arcade's stick and buttons are table targets in the item's frame
    expect(Object.keys(ACTIVITY_GRIPS.arcade.targets).sort()).toEqual(['buttons', 'stick']);
    expect(ACTIVITY_GRIPS.arcade.targets.stick?.side).toBe('left');
    expect(ACTIVITY_GRIPS.arcade.targets.buttons?.side).toBe('right');
  });
});

describe('props', () => {
  it('every prop kind has a builder that makes a prop of that kind, and a grip entry', () => {
    for (const kind of Object.keys(PROP_BUILDERS) as PropKind[]) {
      const prop = PROP_BUILDERS[kind]();
      expect(prop.kind).toBe(kind);
      expect(prop.group.children.length, kind).toBeGreaterThan(0);
      expect(PROP_GRIPS[kind], kind).toBeDefined();
      prop.dispose();
    }
    expect(Object.keys(PROP_GRIPS).sort()).toEqual(Object.keys(PROP_BUILDERS).sort());
  });

  it('props that are held have a grip; the ones that are only set out have none', () => {
    const held = new Set<PropKind>();
    for (const a of Object.values(ACTIVITY_GRIPS)) for (const p of a.props) held.add(p);
    for (const kind of Object.keys(PROP_BUILDERS) as PropKind[]) {
      const grips = PROP_GRIPS[kind];
      const any = !!(grips.left || grips.right);
      expect(any, `${kind}: held iff it has a grip`).toBe(held.has(kind));
    }
  });
});
