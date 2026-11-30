import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { ACTIVITY_KINDS } from '@shared/home/activities';
import { PoolSim } from '../agents/poolSim';
import { HOUSE_CATALOG } from '../data/houseCatalog';
import { spotLabel } from './interactions';
import {
  PLAYABLE,
  STATION_PROMPTS,
  StationPlay,
  arcPoint,
  canPlay,
  rallyLength,
  roll,
  shotMade,
  type PlaySetup,
} from './stationPlay';
import type { Effects } from '../toys/Effects';
import type { ToySfx } from '../toys/toySfx';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

class FakeFx {
  calls: string[] = [];
  sparkle = () => void this.calls.push('sparkle');
  puff = () => void this.calls.push('puff');
  droplets = () => void this.calls.push('droplets');
  pour = () => void this.calls.push('pour');
}
class FakeSfx {
  played: string[] = [];
  play(n: string) {
    this.played.push(n);
  }
}

const setup = (kind: PlaySetup['kind']): PlaySetup => ({
  kind,
  x: 0,
  z: 0,
  floorY: 0,
  yaw: 0,
  seed: 5,
  points: {
    rebound: { x: 0, y: 0, z: 3 },
    rack: { x: 0, y: 0.9, z: 1.6 },
    player_0: { x: 0, y: 0.9, z: -0.8 },
    player_1: { x: 0, y: 0.9, z: 1.6 },
    serve: { x: 0, y: 0.9, z: 0 },
    coin: { x: 0, y: 1, z: 0.6 },
    mug: { x: 0.4, y: 0.6, z: 0.3 },
  },
});

function run(kind: PlaySetup['kind'], presses = 1, seconds = 4) {
  const fx = new FakeFx();
  const sfx = new FakeSfx();
  const root = new Group();
  const cam = new Group();
  const play = new StationPlay(root, fx as unknown as Effects, sfx as unknown as ToySfx);
  play.begin(setup(kind), cam as never);
  const eye = new Vector3(0, 1.6, 0);
  const dir = new Vector3(0, 0, 1);
  let used = 0;
  for (let i = 0; i < presses; i++) {
    if (play.press(eye, dir)) used++;
    for (let t = 0; t < seconds * 30; t++) play.update(1 / 30, eye);
  }
  return { play, fx, sfx, used, root, cam };
}

describe('stations the owner can play', () => {
  it('every station in the shop has a play, and a prompt that names it', () => {
    const stations = HOUSE_CATALOG.filter((i) => i.activity);
    expect(stations.length).toBeGreaterThanOrEqual(9);
    for (const it of stations) {
      expect(canPlay(it.activity), `${it.id} (${it.activity}) has no play`).toBe(true);
      const lab = spotLabel({
        index: 0,
        kind: 'station',
        at: { x: 0, z: 0 },
        activity: it.activity,
      });
      expect(lab?.label, it.id).toBe(STATION_PROMPTS[it.activity as string]);
    }
  });

  it('a station kind with no play shows no prompt at all', () => {
    for (const kind of ACTIVITY_KINDS) {
      const lab = spotLabel({ index: 0, kind: 'station', at: { x: 0, z: 0 }, activity: kind });
      expect(lab === null, kind).toBe(!canPlay(kind));
    }
    expect(Object.keys(STATION_PROMPTS).sort()).toEqual([...PLAYABLE].sort());
  });

  it('every play does something visible and audible when used', () => {
    for (const kind of PLAYABLE) {
      if (kind === 'sunbathe' || kind === 'swim') continue;
      const r = run(kind);
      expect(r.used, kind).toBe(1);
      expect(r.sfx.played.length, `${kind} makes no sound`).toBeGreaterThan(0);
      expect(r.play.log.length, kind).toBeGreaterThan(1);
      r.play.end();
    }
  });

  it('swimming and sunbathing move the view; a kick splashes', () => {
    const swim = run('swim', 1, 1);
    expect(swim.fx.calls).toContain('droplets');
    expect(swim.sfx.played).toContain('splash');
    expect(Math.abs(swim.play.offset.dy)).toBeGreaterThan(0.1);
    const sun = run('sunbathe', 0, 1);
    expect(sun.play.prompt?.text).toMatch(/sun/i);
    expect(sun.fx.calls).toContain('sparkle');
  });

  it('the hoop shot arcs to the rim and then goes in or comes off it, shot after shot', () => {
    const r = run('basketball', 6, 4);
    expect(r.play.log.filter((l) => l.startsWith('shot:')).length).toBe(6);
    expect(r.play.log).toContain('shot:made');
    expect(r.play.log).toContain('shot:miss');
    expect(r.play.prompt?.text).toMatch(/of 6/);
    // the ball is held again, no stray balls are left behind
    expect(r.root.children.filter((c) => (c as { isMesh?: boolean }).isMesh).length).toBe(0);
  });

  it('counts the baskets of this visit only', () => {
    const play = new StationPlay(
      new Group(),
      new FakeFx() as unknown as Effects,
      new FakeSfx() as unknown as ToySfx,
    );
    const eye = new Vector3(0, 1.6, 0);
    const shoot = (): void => {
      play.press(eye, new Vector3(0, 0, 1));
      for (let t = 0; t < 4; t += 1 / 60) play.update(1 / 60, eye);
    };
    const seeds = [...Array(50).keys()].map((i) => i + 1);
    const cam = new Group() as never;
    play.begin({ ...setup('basketball'), seed: seeds.find((s) => shotMade(s, 0))! }, cam);
    shoot();
    expect(play.prompt?.text).toContain('Swish! 1 of 1');
    // back at the hoop later: the first shot misses
    play.begin({ ...setup('basketball'), seed: seeds.find((s) => !shotMade(s, 0))! }, cam);
    shoot();
    expect(play.prompt?.text).toContain('Off the rim. 0 of 1');
  });

  it('a click while a shot is in the air is ignored (one ball at a time)', () => {
    const fx = new FakeFx();
    const play = new StationPlay(
      new Group(),
      fx as unknown as Effects,
      new FakeSfx() as unknown as ToySfx,
    );
    play.begin(setup('basketball'), new Group() as never);
    const eye = new Vector3(0, 1.6, 0);
    const dir = new Vector3(0, 0, 1);
    expect(play.press(eye, dir)).toBe(true);
    expect(play.press(eye, dir)).toBe(false);
  });

  it('the cue ball breaks the rack, a rally goes over the net, the plants get watered, the page turns', () => {
    expect(run('pool').play.log).toContain('break');
    expect(run('pingpong', 1, 6).play.log.some((l) => l.startsWith('rally:'))).toBe(true);
    const w = run('garden', 1, 4);
    expect(w.play.log).toContain('water');
    expect(w.fx.calls).toContain('pour');
    expect(run('reading').play.log).toContain('page');
    expect(run('arcade', 1, 2).play.log).toContain('coin');
    expect(run('console', 1, 2).play.log).toContain('level');
  });

  it('ending the play removes the prop from the hands', () => {
    const r = run('pool', 0);
    expect(r.cam.children.length).toBe(1);
    r.play.end();
    expect(r.cam.children.length).toBe(0);
    expect(r.play.active).toBe(false);
  });
});

describe('the pure parts of the plays', () => {
  it('shots go in about half the time and never miss three in a row', () => {
    for (let seed = 1; seed < 200; seed++) {
      let misses = 0;
      let made = 0;
      for (let n = 0; n < 40; n++) {
        if (shotMade(seed * 7919, n)) {
          made++;
          misses = 0;
        } else misses++;
        expect(misses).toBeLessThan(3);
      }
      expect(made).toBeGreaterThan(8);
    }
  });

  it('a throw arc starts at the hand, ends at the target and peaks in the middle', () => {
    const a = new Vector3(0, 1, 0);
    const b = new Vector3(0, 2.3, 4);
    const out = new Vector3();
    expect(arcPoint(a, b, 1, 0, out).y).toBeCloseTo(1);
    expect(arcPoint(a, b, 1, 1, out).distanceTo(b)).toBeCloseTo(0);
    expect(arcPoint(a, b, 1, 0.5, out).y).toBeCloseTo(1.65 + 1);
  });

  it('rolls are stable and rallies are two to four hits', () => {
    expect(roll(3, 4)).toBe(roll(3, 4));
    for (let n = 0; n < 50; n++) {
      const r = rallyLength(9, n);
      expect(r).toBeGreaterThanOrEqual(2);
      expect(r).toBeLessThanOrEqual(4);
    }
  });
});

describe('the other prompts of the house have something behind them', () => {
  it('every gadget that shows a prompt has a use() that does something', () => {
    const src = read('../gadgets/behaviors.ts');
    const blocks = src.split(/\nfunction (?=[a-zA-Z]+\(s: BehaviorSpec)/).slice(1);
    expect(blocks.length).toBeGreaterThan(15);
    for (const b of blocks) {
      const name = /^([a-zA-Z]+)/.exec(b)?.[1];
      if (/label: \(\) => null/.test(b)) continue; // the status board and the monitors only show
      expect(/\n\s+use\((\))?\s*\{/.test(b), `${name} shows a prompt but has no use()`).toBe(true);
      const use = /\n\s+use\(\) \{([\s\S]*?)\n {4}\},\n/.exec(b)?.[1] ?? '';
      expect(
        /env\.(sfx|note|music|setHour)|return \{|= !|= [a-z0-9.]+;|burst|rounds\+\+/.test(use),
        `${name}.use() does nothing`,
      ).toBe(true);
    }
  });

  it('every prompt the garden offers is handled when E is pressed', () => {
    const src = read('../world/GardenKit.ts');
    const targets = [...src.matchAll(/add\(\s*`([a-z]+):/g)].map((m) => m[1]);
    expect(new Set(targets)).toEqual(new Set(['pond', 'fire', 'swing', 'chime', 'bath', 'lights']));
    for (const t of new Set(targets)) expect(src, t).toContain(`case '${t}'`);
  });
});

describe('the pool table and the cabinet screen are the real thing', () => {
  function table() {
    const group = new Group();
    group.position.set(5, 0, 5);
    group.rotation.y = 0.7;
    const root = new Group();
    group.add(root);
    const balls: Mesh[] = [];
    for (let i = 0; i < 16; i++) {
      const m = new Mesh(new BoxGeometry(0.05, 0.05, 0.05));
      m.name = `ball_${i}`;
      const p =
        i === 0
          ? { x: -0.6, z: 0 }
          : (PoolSim.rack({ x: 0.55, z: 0 })[i - 1] as { x: number; z: number });
      m.position.set(p.x, 0.9, p.z);
      root.add(m);
      balls.push(m);
    }
    return { group, root, balls };
  }
  const where = (m: Mesh): Vector3 => m.getWorldPosition(new Vector3());

  function start(kind: PlaySetup['kind'], model: { group: Group; root: Group }) {
    const fx = new FakeFx();
    const play = new StationPlay(
      new Group(),
      fx as unknown as Effects,
      new FakeSfx() as unknown as ToySfx,
    );
    play.begin({ ...setup(kind), model }, new Group() as never);
    return play;
  }
  const settle = (play: StationPlay, seconds: number): void => {
    for (let t = 0; t < seconds * 60; t++) play.update(1 / 60, new Vector3(0, 1.6, 0));
  };

  it("the break scatters the table's own balls and they stay where they stop, with the prompt following", () => {
    const t = table();
    const play = start('pool', t);
    expect(play.prompt?.text).toMatch(/^Break the rack/);
    const rack = t.balls.map(where);
    expect(play.press(new Vector3(0, 1.6, 0), new Vector3(1, 0, 0))).toBe(true);
    settle(play, 7);
    const moved = t.balls.filter((b, i) => where(b).distanceTo(rack[i] as Vector3) > 0.05).length;
    expect(moved).toBeGreaterThan(4);
    expect(play.log).toContain('break');
    expect(play.prompt?.text).toMatch(/^Take a shot · .*left/);
    // they are still scattered after the player gets up and sits down again
    const after = t.balls.map((b) => ({ v: b.visible, p: where(b) }));
    play.end();
    const again = start('pool', t);
    t.balls.forEach((ball, i) => {
      const was = after[i] as { v: boolean; p: Vector3 };
      expect(ball.visible).toBe(was.v);
      if (was.v) expect(where(ball).distanceTo(was.p)).toBeLessThan(1e-6);
    });
    expect(again.prompt?.text).toMatch(/^Take a shot/);
  });

  it('when the table is clear the prompt says to rack, and a click racks the balls again', () => {
    const t = table();
    const play = start('pool', t);
    const rack = t.balls.map(where);
    for (let i = 1; i < 16; i++) (t.balls[i] as Mesh).visible = false;
    play.end();
    const again = start('pool', t);
    expect(again.prompt?.text).toMatch(/^Rack the balls/);
    expect(again.press(new Vector3(), new Vector3(1, 0, 0))).toBe(true);
    for (let i = 0; i < 16; i++) {
      expect((t.balls[i] as Mesh).visible).toBe(true);
      expect(where(t.balls[i] as Mesh).distanceTo(rack[i] as Vector3)).toBeLessThan(0.02);
    }
    expect(again.prompt?.text).toMatch(/^Break the rack/);
  });

  it('the cabinet shows its title screen until a coin is in, then the game, then the title again', () => {
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    const group = new Group();
    const attract = new Mesh(new BoxGeometry());
    attract.name = 'ArcadeAttract';
    group.add(attract);
    const play = start('arcade', { group, root: group });
    expect(attract.visible).toBe(true);
    expect(play.prompt?.text).toMatch(/^Drop in a coin/);
    play.press(new Vector3(0, 1.6, 0), new Vector3(0, 0, 1));
    settle(play, 1.5);
    expect(attract.visible).toBe(false);
    // while the game runs the prompt says so and offers no coin; a click is ignored
    expect(play.prompt?.text).toMatch(/^Playing · Score [\d,]+ · E to stop/);
    expect(play.press(new Vector3(0, 1.6, 0), new Vector3(0, 0, 1))).toBe(false);
    settle(play, 10);
    expect(attract.visible).toBe(true);
    expect(play.prompt?.text).toMatch(/^Drop in another coin · Game over · Score/);
    play.end();
    vi.unstubAllGlobals();
  });

  it('every prompt line starts with what the click does', () => {
    const verbs: Record<string, RegExp> = {
      basketball: /^Shoot a hoop/,
      pingpong: /^Serve the ball/,
      console: /^Play the next level/,
      reading: /^Turn the page/,
      garden: /^Water the plants/,
      swim: /^Kick and splash/,
    };
    for (const [kind, re] of Object.entries(verbs))
      expect(run(kind as PlaySetup['kind'], 0).play.prompt?.text, kind).toMatch(re);
  });
});
