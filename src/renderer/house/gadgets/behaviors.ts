import {
  AdditiveBlending,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type Object3D,
} from 'three';
import type { ExtraGadget } from '@shared/home/catalogExtras';
import { CREW_TIPS, PIANO_TUNES, SNACKS, clockWords, pickFresh } from '@shared/home/gadgetText';
import type { Rect } from '@shared/home/geometry';
import type { BoardRow } from '../board/boardRows';
import { PAL, Piece } from '../world/catalog/kit';
import { LIVING_POINTS } from '../world/catalog/models/living';
import { OUTDOOR_POINTS } from '../world/catalog/models/outdoor';
import {
  USEFUL_POINTS,
  catFigure,
  clawFigure,
  dogFigure,
  vacuumRobot,
  type ScreenSpot,
} from '../world/catalog/models/useful';
import { VEHICLE_POINTS, type VehiclePoints } from '../world/catalog/models/vehicles';
import type { GadgetMusic, JukeboxStyle } from './gadgetMusic';
import { JUKEBOX_STYLES, STYLE_NAMES } from './gadgetMusic';
import type { GadgetNote } from './GadgetNote';
import type { GadgetSfx } from './gadgetSfx';
import { PUFFS, Puffs } from './Puffs';

// What a behaviour may use.
export interface GadgetEnv {
  sfx: GadgetSfx;
  music: GadgetMusic;
  note: GadgetNote;
  // The house board's rows: every agent, what it is doing (read-only).
  rows(): readonly BoardRow[];
  night(): number;
  /** hold the sky at this hour (null: the clock again) */
  setHour(hour: number | null): void;
  reduced(): boolean;
  // The room the item stands in (lot metres, the item frame turned) and the footprints in it, for
  // the vacuum.
  room(): { rect: Rect; obstacles: Rect[] } | null;
  toLot(x: number, z: number): { x: number; z: number };
  fromLot(x: number, z: number): { x: number; z: number };
}

export interface BehaviorFrame {
  dist: number;
  seatedHere: boolean;
  night: number;
  reduced: boolean;
  t: number;
}

export interface Settle {
  x: number;
  z: number;
  surface: number;
  /** Heading in the item frame (0 looks toward +z, the piece's front) */
  yaw: number;
  pose: 'sit' | 'lie' | 'stand';
}

export interface Behavior {
  readonly group: Group;
  label(): string | null;
  aim: { x: number; z: number; hx: number; hz: number; y0: number; y1: number };
  /** How strongly the crosshair prefers this over a neighbour (default 2 */
  priority?: number;
  use(): Settle | null;
  update(dt: number, f: BehaviorFrame): void;
  /** while the player sits here: the prompt (null keeps the house's "Stand up") */
  seatedPrompt?(): { key: string; text: string } | null;
  /** A key while seated here (lower case): true when it was used */
  key?(k: string): boolean;
  leave?(): void;
  pause?(): void;
  drive?(d: { speed: number; load: number } | null): void;
  agent?(run: AgentRun | null): void;
  state(): Record<string, unknown>;
  dispose(): void;
}

export interface AgentRun {
  speed: number;
  load: number;
  lights: boolean;
}

export interface BehaviorSpec {
  kind: ExtraGadget;
  itemId: string;
  variantSwatch: string;
  w: number;
  d: number;
  height: number;
  uid: string;
}

const loudness = (dist: number, range = 12): number => {
  const k = Math.max(0, 1 - dist / range);
  return k * k;
};

const box = (s: BehaviorSpec, y1 = s.height): Behavior['aim'] => ({
  x: 0,
  z: 0,
  hx: s.w / 2,
  hz: s.d / 2,
  y0: 0,
  y1: Math.max(0.5, y1),
});

function canvasPlane(
  spot: ScreenSpot,
  px: number,
): { mesh: Mesh; canvas: HTMLCanvasElement; tex: CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = Math.round((px * spot.h) / spot.w);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const mat = new MeshBasicMaterial({ map: tex, toneMapped: false });
  const mesh = new Mesh(new PlaneGeometry(spot.w, spot.h), mat);
  mesh.position.set(spot.x, spot.y, spot.z);
  mesh.rotation.y = spot.ry;
  return { mesh, canvas, tex };
}

const STATUS_COLOURS: Record<BoardRow['status'], string> = {
  waiting: '#F08A6E',
  error: '#D9534A',
  finished: '#5E9F5A',
  working: '#5876A8',
  idle: '#9AA3AF',
};

function ellipsis(g: CanvasRenderingContext2D, text: string, max: number): string {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mm of mats) {
      const mb = mm as MeshBasicMaterial;
      // the kit's palette materials are shared: only what this behaviour made itself goes
      if (mb.userData?.gadgetOwned) {
        mb.map?.dispose();
        mb.dispose();
      }
    }
  });
  root.removeFromParent();
}

const owned = <T extends MeshBasicMaterial>(m: T): T => {
  m.userData.gadgetOwned = true;
  return m;
};

function coffee(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const c = USEFUL_POINTS.cup;
  const steam = new Puffs(PUFFS.steam);
  steam.points.position.set(c.x, c.y + 0.02, c.z);
  group.add(steam.points);
  let brewing = 0;
  let warm = 0;
  return {
    group,
    aim: box(s, 1.4),
    label: () => (brewing > 0 ? 'Brewing…' : 'Brew an espresso'),
    use() {
      if (brewing > 0) return null;
      brewing = 3.4;
      env.sfx.play('gurgle');
      return null;
    },
    update(dt) {
      if (brewing > 0) {
        brewing -= dt;
        steam.active = true;
        if (brewing <= 0) {
          warm = 30;
          env.note.show(
            'Espresso bar',
            'A fresh espresso, just how you like it. Enjoy it while it is warm.',
          );
        }
      } else if (warm > 0) {
        warm -= dt;
        steam.rate = Math.max(0.25, warm / 30);
        if (warm <= 0) steam.active = false;
      }
      steam.update(dt);
    },
    state: () => ({ brewing: brewing > 0, warm: warm > 0, steam: steam.count }),
    dispose: () => {
      steam.dispose();
      disposeTree(group);
    },
  };
}

function jukebox(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const r = USEFUL_POINTS.jukeRecord;
  const disc = new Piece();
  disc.cyl(0.2, 0.2, 0.008, 0, 0, 0, PAL.ink, 28, { rx: Math.PI / 2 });
  disc.cyl(0.07, 0.07, 0.01, 0, 0, 0, PAL.coral, 18, { rx: Math.PI / 2 });
  disc.ring(0.13, 0.003, 0, 0, 0.009, PAL.charcoal);
  disc.bake();
  disc.group.position.set(r.x, r.y + 0.1, r.z + 0.005);
  group.add(disc.group);
  const notes = new Puffs(PUFFS.notes);
  notes.points.position.set(0, 1.6, 0.2);
  group.add(notes.points);
  let style: JukeboxStyle | null = null;
  return {
    group,
    aim: box(s),
    label: () => {
      if (style === null) return 'Play the jukebox';
      const i = JUKEBOX_STYLES.indexOf(style);
      const next = JUKEBOX_STYLES[i + 1];
      return next ? `Next: ${STYLE_NAMES[next]}` : 'Turn the jukebox off';
    },
    use() {
      const i = style === null ? -1 : JUKEBOX_STYLES.indexOf(style);
      style = JUKEBOX_STYLES[i + 1] ?? null;
      env.music.play(style);
      env.sfx.play('click');
      if (style) env.note.show('Jukebox', `Now playing: ${STYLE_NAMES[style]}`, 3.5);
      return null;
    },
    update(dt, f) {
      // another jukebox took the music
      if (style !== null && env.music.style !== style) style = null;
      const playing = style !== null;
      if (playing) {
        env.music.setDistanceGain(loudness(f.dist, 16));
        if (!f.reduced) disc.group.rotation.z -= dt * 3.4;
      }
      notes.active = playing && f.dist < 10;
      notes.rate = 0.4;
      notes.update(dt);
    },
    state: () => ({ style }),
    dispose: () => {
      if (style !== null) env.music.play(null);
      notes.dispose();
      disposeTree(group);
    },
  };
}

function drawBoard(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  rows: readonly BoardRow[],
): void {
  g.fillStyle = '#FBFAF6';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#2F4A72';
  g.font = '700 30px "Segoe Print", "Comic Sans MS", system-ui, sans-serif';
  g.fillText('Crew today', 22, 42);
  g.strokeStyle = '#2F4A72';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(22, 52);
  g.lineTo(210, 50);
  g.stroke();
  if (rows.length === 0) {
    g.fillStyle = '#5B6372';
    g.font = '500 22px system-ui, sans-serif';
    g.fillText('No agents yet. They will show up here.', 22, 100);
    return;
  }
  const lineH = Math.min(46, (h - 80) / Math.min(rows.length, 6));
  rows.slice(0, 6).forEach((r, i) => {
    const y = 88 + i * lineH;
    g.fillStyle = STATUS_COLOURS[r.status];
    g.beginPath();
    g.arc(32, y - 8, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2B2F3A';
    g.font = '700 22px system-ui, sans-serif';
    g.fillText(ellipsis(g, r.name, 130), 52, y);
    g.fillStyle = r.status === 'waiting' ? '#B8453A' : '#3E4350';
    g.font = '500 20px system-ui, sans-serif';
    const tail = r.since ? `  ${r.since}` : '';
    g.fillText(ellipsis(g, r.headline + tail, w - 210), 190, y);
  });
  if (rows.length > 6) {
    g.fillStyle = '#5B6372';
    g.font = '500 18px system-ui, sans-serif';
    g.fillText(`and ${rows.length - 6} more on the house board (N)`, 22, h - 16);
  }
}

function statusBoard(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const b = USEFUL_POINTS.board;
  const { mesh, canvas, tex } = canvasPlane({ ...b, z: b.z + 0.003 }, 640);
  owned(mesh.material as MeshBasicMaterial);
  group.add(mesh);
  let clock = 0;
  let key = '';
  return {
    group,
    aim: box(s),
    label: () => null,
    use: () => null,
    update(dt, f) {
      clock -= dt;
      if (clock > 0 || f.dist > 14) return;
      clock = 1.5;
      const rows = env.rows();
      const k = rows.map((r) => `${r.id}|${r.status}|${r.headline}|${r.since}`).join('\n');
      if (k === key) return;
      key = k;
      const g = canvas.getContext('2d');
      if (!g) return;
      drawBoard(g, canvas.width, canvas.height, rows);
      tex.needsUpdate = true;
    },
    state: () => ({ rows: key.split('\n').filter(Boolean).length }),
    dispose: () => {
      tex.dispose();
      disposeTree(group);
    },
  };
}

function monitors(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const screens = USEFUL_POINTS.monitors.map((m) => {
    const p = canvasPlane({ ...m, y: m.y - m.h / 2 - 0.015, z: m.z + 0.004 }, 320);
    owned(p.mesh.material as MeshBasicMaterial);
    group.add(p.mesh);
    return p;
  });
  let clock = 0;
  let focus = 0;
  let tick = 0;
  return {
    group,
    aim: box(s, 0.9),
    label: () => null,
    use: () => null,
    update(dt, f) {
      clock -= dt;
      if (clock > 0 || f.dist > 12) return;
      clock = 1.2;
      tick++;
      const rows = env.rows();
      // the middle screen follows whoever needs the user, else whoever is working, else turns
      // through everyone slowly
      const pick =
        rows.findIndex((r) => r.status === 'waiting') >= 0
          ? rows.findIndex((r) => r.status === 'waiting')
          : rows.findIndex((r) => r.status === 'working');
      if (pick >= 0) focus = pick;
      else if (tick % 5 === 0 && rows.length > 0) focus = (focus + 1) % rows.length;
      const [left, mid, right] = screens as [
        (typeof screens)[number],
        (typeof screens)[number],
        (typeof screens)[number],
      ];
      // left: the roster
      let g = left.canvas.getContext('2d');
      if (g) {
        const { width: w, height: h } = left.canvas;
        g.fillStyle = '#17202D';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#7FD4FF';
        g.font = '700 16px ui-monospace, Consolas, monospace';
        g.fillText('AGENTS', 14, 24);
        rows.slice(0, 6).forEach((r, i) => {
          const y = 50 + i * 24;
          g!.fillStyle = STATUS_COLOURS[r.status];
          g!.fillRect(14, y - 11, 10, 10);
          g!.fillStyle = '#E6EEF8';
          g!.font = '500 15px ui-monospace, Consolas, monospace';
          g!.fillText(ellipsis(g!, `${r.name}  ${r.status}`, w - 40), 32, y);
        });
        if (rows.length === 0) {
          g.fillStyle = '#9AA3AF';
          g.fillText('nobody here yet', 14, 52);
        }
        left.tex.needsUpdate = true;
      }
      // middle: the focused agent's current activity, in its own words
      g = mid.canvas.getContext('2d');
      if (g) {
        const { width: w, height: h } = mid.canvas;
        g.fillStyle = '#121A26';
        g.fillRect(0, 0, w, h);
        const r = rows[focus];
        if (r) {
          g.fillStyle = r.color || '#7FD4FF';
          g.fillRect(0, 0, w, 6);
          g.fillStyle = '#E6EEF8';
          g.font = '700 22px system-ui, sans-serif';
          g.fillText(ellipsis(g, r.name, w - 28), 14, 36);
          g.fillStyle = STATUS_COLOURS[r.status];
          g.font = '600 15px ui-monospace, Consolas, monospace';
          g.fillText(r.status.toUpperCase() + (r.since ? `  ${r.since}` : ''), 14, 60);
          g.fillStyle = '#C8D3E0';
          g.font = '500 16px system-ui, sans-serif';
          // wrap the headline over three lines
          const words = r.headline.split(/\s+/);
          let line = '';
          let y = 88;
          for (const word of words) {
            const tryLine = line ? `${line} ${word}` : word;
            if (g.measureText(tryLine).width > w - 28 && line) {
              g.fillText(line, 14, y);
              y += 21;
              line = word;
              if (y > 130) break;
            } else line = tryLine;
          }
          if (y <= 130 && line) g.fillText(ellipsis(g, line, w - 28), 14, y);
          if (r.where) {
            g.fillStyle = '#7F8AA0';
            g.font = '500 13px system-ui, sans-serif';
            g.fillText(ellipsis(g, r.where, w - 28), 14, h - 14);
          }
          // a working agent's activity bar moves; a waiting one blinks
          if (r.status === 'working' && !f.reduced) {
            g.fillStyle = '#5876A8';
            g.fillRect(((tick * 23) % (w + 80)) - 80, h - 6, 80, 4);
          }
          if (r.status === 'waiting' && tick % 2 === 0) {
            g.fillStyle = '#F08A6E';
            g.beginPath();
            g.arc(w - 18, 28, 7, 0, Math.PI * 2);
            g.fill();
          }
        } else {
          g.fillStyle = '#9AA3AF';
          g.font = '500 16px system-ui, sans-serif';
          g.fillText('Waiting for your agents to arrive.', 14, 40);
        }
        mid.tex.needsUpdate = true;
      }
      // right: the counts
      g = right.canvas.getContext('2d');
      if (g) {
        const { width: w, height: h } = right.canvas;
        g.fillStyle = '#17202D';
        g.fillRect(0, 0, w, h);
        const counts: [string, number, string][] = [
          ['need you', rows.filter((r) => r.status === 'waiting').length, STATUS_COLOURS.waiting],
          ['working', rows.filter((r) => r.status === 'working').length, STATUS_COLOURS.working],
          ['finished', rows.filter((r) => r.status === 'finished').length, STATUS_COLOURS.finished],
          ['idle', rows.filter((r) => r.status === 'idle').length, STATUS_COLOURS.idle],
        ];
        counts.forEach(([label, n, col], i) => {
          const x = 14 + (i % 2) * (w / 2);
          const y = 58 + Math.floor(i / 2) * 76;
          g!.fillStyle = col;
          g!.font = '700 40px system-ui, sans-serif';
          g!.fillText(String(n), x, y);
          g!.fillStyle = '#C8D3E0';
          g!.font = '500 14px system-ui, sans-serif';
          g!.fillText(label, x, y + 20);
        });
        right.tex.needsUpdate = true;
      }
    },
    state: () => ({ focus }),
    dispose: () => {
      for (const sc of screens) sc.tex.dispose();
      disposeTree(group);
    },
  };
}

function fridge(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const d = USEFUL_POINTS.fridgeDoor;
  const spill = new Mesh(
    new PlaneGeometry(0.9, 1.4),
    owned(
      new MeshBasicMaterial({
        color: new Color('#FFF6DA'),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(d.x, 0.012, d.z + 0.6);
  group.add(spill);
  let open = 0;
  let last: string | null = null;
  return {
    group,
    aim: box(s),
    label: () => 'Grab a snack',
    use() {
      if (open > 0) return null;
      open = 1.6;
      env.sfx.play('door');
      last = pickFresh(SNACKS, last, Math.random());
      window.setTimeout(() => env.sfx.play('crunch', 0.8), 900);
      env.note.show('Snack fridge', `You grab ${last}.`, 3.5);
      return null;
    },
    update(dt) {
      if (open > 0) open -= dt;
      const m = spill.material as MeshBasicMaterial;
      const target = open > 0.2 ? 0.35 : 0;
      m.opacity += (target - m.opacity) * Math.min(1, dt * 8);
      spill.visible = m.opacity > 0.01;
    },
    state: () => ({ open: open > 0, last }),
    dispose: () => disposeTree(group),
  };
}

function bath(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const t = USEFUL_POINTS.tub;
  const water = new Mesh(
    new CircleGeometry(1, 32),
    owned(
      new MeshBasicMaterial({
        color: new Color('#9FD8EC'),
        transparent: true,
        opacity: 0.85,
        toneMapped: false,
      }),
    ),
  );
  water.rotation.x = -Math.PI / 2;
  water.scale.set(t.rx, t.rz, 1);
  water.visible = false;
  group.add(water);
  const foam = new Puffs({
    ...PUFFS.bubbles,
    area: [t.rx * 0.7, 0, t.rz * 0.7],
    size: 0.06,
    count: 18,
  });
  group.add(foam.points);
  const stream = new Puffs(PUFFS.stream);
  stream.points.position.set(t.spoutX - 0.04, t.spoutY - 0.02, 0);
  group.add(stream.points);
  const steam = new Puffs({ ...PUFFS.bigSteam, area: [0.5, 0, 0.25], size: 0.25, count: 10 });
  group.add(steam.points);
  let level = 0;
  let filling = false;
  return {
    group,
    aim: box(s),
    label: () => (filling || level > 0.95 ? 'Pull the plug' : 'Run a bath'),
    use() {
      filling = !(filling || level > 0.95);
      env.sfx.play('click');
      if (filling) env.note.show('Clawfoot tub', 'Running a warm bath…', 3);
      return null;
    },
    update(dt, f) {
      const goal = filling ? 1 : 0;
      const speed = filling ? 0.12 : 0.25;
      level += Math.sign(goal - level) * Math.min(Math.abs(goal - level), dt * speed);
      if (filling && level >= 1) filling = false;
      water.visible = level > 0.02;
      const y = 0.22 + (t.y - 0.22) * level;
      water.position.set(t.x, y, t.z);
      const k = 0.55 + 0.45 * level;
      water.scale.set(t.rx * k, t.rz * k, 1);
      stream.active = filling;
      foam.points.position.set(t.x, y + 0.01, t.z);
      foam.active = level > 0.6;
      steam.points.position.set(t.x, y + 0.1, t.z);
      steam.active = level > 0.5;
      stream.update(dt);
      foam.update(dt);
      steam.update(dt);
      env.sfx.loop(`bath:${s.uid}`, 'water', filling ? loudness(f.dist, 10) : 0);
    },
    state: () => ({ level: Math.round(level * 100) / 100, filling }),
    dispose: () => {
      env.sfx.loop(`bath:${s.uid}`, 'water', 0);
      for (const p of [foam, stream, steam]) p.dispose();
      disposeTree(group);
    },
  };
}

function shower(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const h = USEFUL_POINTS.shower;
  const rain = new Puffs(PUFFS.rain);
  rain.points.position.set(h.x - 0.1, h.y - 0.02, h.z);
  group.add(rain.points);
  const steam = new Puffs({ ...PUFFS.bigSteam, area: [0.3, 0.6, 0.3], size: 0.3, count: 12 });
  steam.points.position.set(0, 0.9, 0);
  group.add(steam.points);
  let on = false;
  let time = 0;
  return {
    group,
    aim: box(s),
    label: () => (on ? 'Turn the shower off' : 'Turn the shower on'),
    use() {
      on = !on;
      time = 0;
      env.sfx.play('click');
      return null;
    },
    update(dt, f) {
      if (on) time += dt;
      rain.active = on;
      steam.active = on && time > 3;
      rain.update(dt);
      steam.update(dt);
      env.sfx.loop(`shower:${s.uid}`, 'shower', on ? loudness(f.dist, 10) : 0);
    },
    state: () => ({ on }),
    dispose: () => {
      env.sfx.loop(`shower:${s.uid}`, 'shower', 0);
      rain.dispose();
      steam.dispose();
      disposeTree(group);
    },
  };
}

function vacuum(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const robot = vacuumRobot();
  const dock = USEFUL_POINTS.dock;
  robot.position.set(dock.x, 0, dock.z);
  group.add(robot);
  let mode: 'docked' | 'cleaning' | 'returning' = 'docked';
  let heading = 0;
  let timer = 0;
  let turnLeft = 0;
  const speed = 0.32;
  const free = (lx: number, lz: number, room: { rect: Rect; obstacles: Rect[] }): boolean => {
    const r = room.rect;
    const pad = 0.24;
    if (lx < r.minX + pad || lx > r.maxX - pad || lz < r.minZ + pad || lz > r.maxZ - pad)
      return false;
    return !room.obstacles.some(
      (o) => lx > o.minX - 0.2 && lx < o.maxX + 0.2 && lz > o.minZ - 0.2 && lz < o.maxZ + 0.2,
    );
  };
  return {
    group,
    aim: { x: 0, z: 0, hx: 0.3, hz: 0.4, y0: 0, y1: 0.5 },
    label: () => (mode === 'docked' ? 'Start the robot vacuum' : 'Send the vacuum home'),
    use() {
      env.sfx.play('beep');
      if (mode === 'docked') {
        mode = 'cleaning';
        timer = 90;
        heading = Math.PI * (0.25 + Math.random() * 0.5);
        // leave the dock straight out first
        robot.position.set(dock.x, 0, dock.z + 0.12);
      } else mode = 'returning';
      return null;
    },
    update(dt, f) {
      env.sfx.loop(`vac:${s.uid}`, 'electric', mode === 'docked' ? 0 : loudness(f.dist, 6) * 0.5);
      if (mode === 'docked') return;
      const room = env.room();
      if (!room) return;
      timer -= dt;
      if (mode === 'cleaning' && timer <= 0) mode = 'returning';
      // in lot metres: steer, then step if the way is free
      const here = env.toLot(robot.position.x, robot.position.z);
      const home = env.toLot(dock.x, dock.z);
      if (mode === 'returning') {
        const want = Math.atan2(home.x - here.x, home.z - here.z);
        let dh = want - heading;
        while (dh > Math.PI) dh -= Math.PI * 2;
        while (dh < -Math.PI) dh += Math.PI * 2;
        if (turnLeft <= 0) heading += Math.sign(dh) * Math.min(Math.abs(dh), dt * 2.4);
        if (Math.hypot(home.x - here.x, home.z - here.z) < 0.12) {
          mode = 'docked';
          robot.position.set(dock.x, 0, dock.z);
          robot.rotation.y = 0;
          return;
        }
      }
      if (turnLeft > 0) {
        turnLeft -= dt;
        heading += dt * 2.2;
      }
      const nx = here.x + Math.sin(heading) * speed * dt;
      const nz = here.z + Math.cos(heading) * speed * dt;
      const nearHome = mode === 'returning' && Math.hypot(home.x - nx, home.z - nz) < 0.7;
      if (free(nx, nz, room) || nearHome) {
        const local = env.fromLot(nx, nz);
        robot.position.set(local.x, 0, local.z);
      } else if (turnLeft <= 0) {
        turnLeft = 0.4 + Math.random() * 0.9;
      }
      // the robot's own heading in the item frame
      const ahead = env.fromLot(here.x + Math.sin(heading), here.z + Math.cos(heading));
      robot.rotation.y = Math.atan2(ahead.x - robot.position.x, ahead.z - robot.position.z);
    },
    state: () => ({ mode, x: robot.position.x, z: robot.position.z }),
    dispose: () => {
      env.sfx.loop(`vac:${s.uid}`, 'electric', 0);
      disposeTree(group);
    },
  };
}

function pet(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const isCat = s.itemId === 'catBed';
  const fig = isCat ? catFigure(s.variantSwatch) : dogFigure(s.variantSwatch);
  const p = USEFUL_POINTS.pet;
  fig.position.set(p.x, p.y, isCat ? p.z : p.z - 0.08);
  if (!isCat) fig.rotation.y = Math.PI / 2;
  group.add(fig);
  const body = fig.getObjectByName('body');
  const head = fig.getObjectByName('head');
  const tail = fig.getObjectByName('tail');
  const headRest = head ? head.rotation.clone() : null;
  const hearts = new Puffs(PUFFS.hearts);
  hearts.points.position.set(0, 0.35, 0);
  group.add(hearts.points);
  let happy = 0;
  let t = Math.random() * 10;
  let awake = 0;
  return {
    group,
    aim: box(s, 0.6),
    label: () => (isCat ? 'Scratch the cat' : 'Pat the dog'),
    use() {
      happy = 3;
      hearts.burst(6);
      env.sfx.play(isCat ? 'purr' : 'woof', 0.8);
      return null;
    },
    update(dt, f) {
      if (f.dist > 20) return;
      t += dt;
      if (happy > 0) happy -= dt;
      awake += ((f.dist < 2.2 || happy > 0 ? 1 : 0) - awake) * Math.min(1, dt * 2);
      const still = f.reduced;
      if (body && !still) body.scale.y = 1 + Math.sin(t * (happy > 0 ? 6 : 1.6)) * 0.035;
      if (head && headRest) {
        head.rotation.x = headRest.x - awake * 0.35;
        head.rotation.z =
          headRest.z + awake * (isCat ? 0.25 : 0) + (still ? 0 : Math.sin(t * 0.7) * 0.03);
      }
      if (tail && !still) {
        const wag = happy > 0 ? (isCat ? 3 : 14) : isCat ? 0.8 : 2 + awake * 6;
        tail.rotation.y = Math.sin(t * wag) * (happy > 0 ? 0.45 : 0.18);
      }
      hearts.update(dt);
    },
    state: () => ({ happy: happy > 0, awake: Math.round(awake * 100) / 100 }),
    dispose: () => {
      hearts.dispose();
      disposeTree(group);
    },
  };
}

function claw(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const k = USEFUL_POINTS.claw;
  const rig = clawFigure();
  rig.position.set(0, k.top, 0);
  group.add(rig);
  const clawPart = rig.getObjectByName('claw');
  const prize = new Piece();
  prize.ball(0.06, 0, 0, 0, PAL.butter, [1, 0.9, 1], 10);
  prize.ball(0.045, 0, 0.08, 0.01, PAL.butter, [1, 1, 1], 10);
  prize.bake();
  prize.group.visible = false;
  group.add(prize.group);
  type Phase = 'idle' | 'move' | 'drop' | 'grab' | 'lift' | 'home' | 'release';
  let phase: Phase = 'idle';
  let t = 0;
  let target = { x: 0, z: 0 };
  let win = false;
  let rounds = 0;
  const chute = { x: 0.28, z: 0.2 };
  return {
    group,
    aim: box(s),
    label: () => (phase === 'idle' ? 'Try the claw machine' : 'The claw is busy…'),
    use() {
      if (phase !== 'idle') return null;
      rounds++;
      target = {
        x: k.x0 + 0.08 + Math.random() * (k.x1 - k.x0 - 0.4),
        z: k.z0 + 0.1 + Math.random() * (k.z1 - k.z0 - 0.2),
      };
      win = Math.random() < 0.4;
      phase = 'move';
      t = 0;
      env.sfx.play('whoosh', 0.6);
      return null;
    },
    update(dt) {
      if (phase === 'idle' || !clawPart) return;
      t += dt;
      const lerp = (a: number, b: number, u: number): number =>
        a + (b - a) * Math.min(1, Math.max(0, u));
      const depth = k.top - k.floor - 0.2;
      switch (phase) {
        case 'move':
          rig.position.x = lerp(chute.x, target.x, t / 1.2);
          rig.position.z = lerp(chute.z, target.z, t / 1.2);
          if (t > 1.3) [phase, t] = ['drop', 0];
          break;
        case 'drop':
          clawPart.position.y = -lerp(0, depth, t / 0.9);
          if (t > 1.0) {
            [phase, t] = ['grab', 0];
            env.sfx.play('drop', 0.6);
          }
          break;
        case 'grab':
          if (t > 0.4) {
            [phase, t] = ['lift', 0];
            prize.group.visible = win;
          }
          break;
        case 'lift':
          clawPart.position.y = -lerp(depth, 0, t / 0.9);
          prize.group.position.set(
            rig.position.x,
            rig.position.y + clawPart.position.y - 0.33,
            rig.position.z,
          );
          if (t > 1.0) [phase, t] = ['home', 0];
          break;
        case 'home':
          rig.position.x = lerp(target.x, chute.x, t / 1.2);
          rig.position.z = lerp(target.z, chute.z, t / 1.2);
          prize.group.position.set(rig.position.x, rig.position.y - 0.33, rig.position.z);
          if (t > 1.3) [phase, t] = ['release', 0];
          break;
        case 'release':
          if (win) prize.group.position.y -= dt * 2;
          if (t > 0.6) {
            phase = 'idle';
            prize.group.visible = false;
            env.sfx.play(win ? 'win' : 'miss');
            env.note.show(
              'Claw machine',
              win
                ? 'You won a plush! It drops into the chute.'
                : 'So close. It slipped out of the claw.',
              3.5,
            );
          }
          break;
      }
    },
    state: () => ({ phase, rounds }),
    dispose: () => disposeTree(group),
  };
}

function telescope(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const e = USEFUL_POINTS.eyepiece;
  let looking = false;
  return {
    group,
    aim: box(s),
    label: () => 'Look through the telescope',
    use() {
      looking = true;
      env.sfx.play('click');
      return { x: e.x, z: e.z + 0.35, surface: 0, yaw: Math.PI, pose: 'stand' };
    },
    update(_dt, f) {
      if (looking && f.seatedHere && !env.note.skyShown)
        env.note.showSky(f.night, Math.floor(f.t / 60));
    },
    seatedPrompt: () => ({ key: 'E', text: 'Step back from the telescope' }),
    leave() {
      looking = false;
      env.note.hideSky();
    },
    state: () => ({ looking, sky: env.note.skyShown }),
    dispose: () => {
      env.note.hideSky();
      disposeTree(group);
    },
  };
}

function sleep(
  s: BehaviorSpec,
  env: GadgetEnv,
  lie: { x: number; y: number; z: number; yaw: number } | null,
): Behavior {
  const group = new Group();
  let slept = 0;
  let hold = 0;
  return {
    group,
    priority: 4,
    // the head end: pillows and headboard (the rest of the bed keeps the house's own "Lie down")
    aim: { x: 0, z: -s.d / 2 + 0.35, hx: s.w / 2 - 0.1, hz: 0.38, y0: 0.4, y1: 1.4 },
    label: () => (env.night() > 0.35 ? 'Sleep until morning' : 'Take a nap'),
    use() {
      const night = env.night() > 0.35;
      env.sfx.play('yawn');
      env.note.sleepFade(() => {
        if (night) {
          env.setHour(7.5);
          hold = 15 * 60;
          slept++;
          env.note.show(
            'Good morning',
            'You slept until morning. The sun is up and the house is quiet.',
            5,
          );
        } else env.note.show('Canopy bed', 'A short nap. You feel rested.', 4);
      }, env.reduced());
      return lie ? { x: lie.x, z: lie.z, surface: lie.y, yaw: lie.yaw, pose: 'lie' } : null;
    },
    update(dt) {
      if (hold > 0) {
        hold -= dt;
        if (hold <= 0) env.setHour(null);
      }
    },
    state: () => ({ slept, holding: hold > 0 }),
    dispose: () => {
      if (hold > 0) env.setHour(null);
      disposeTree(group);
    },
  };
}

function piano(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const notes = new Puffs(PUFFS.notes);
  notes.points.position.set(
    LIVING_POINTS.keys.x,
    LIVING_POINTS.keys.y + 0.3,
    LIVING_POINTS.keys.z - 0.2,
  );
  group.add(notes.points);
  let playing = 0;
  let last: (typeof PIANO_TUNES)[number] | null = null;
  return {
    group,
    aim: box(s, 1.2),
    label: () => (playing > 0 ? 'Playing…' : 'Play the piano'),
    use() {
      if (playing > 0) return null;
      const tune = pickFresh(PIANO_TUNES, last, Math.random());
      last = tune;
      const beat = 0.36;
      let at = 0;
      for (const [n, len] of tune.notes) {
        env.sfx.pianoNote(440 * 2 ** ((n - 69) / 12), at);
        if (len >= 2) env.sfx.pianoNote(440 * 2 ** ((n - 81) / 12), at, 0.6);
        at += len * beat;
      }
      playing = at + 0.6;
      env.note.show('Grand piano', `You play ${tune.name}.`, 3);
      return null;
    },
    update(dt) {
      if (playing > 0) playing -= dt;
      notes.active = playing > 0;
      notes.update(dt);
    },
    state: () => ({ playing: playing > 0 }),
    dispose: () => {
      notes.dispose();
      disposeTree(group);
    },
  };
}

function tips(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  let last: string | null = null;
  let read = 0;
  return {
    group,
    aim: box(s),
    label: () => 'Pull a book',
    use() {
      last = pickFresh(CREW_TIPS, last, Math.random());
      read++;
      env.sfx.play('page');
      env.note.show('Crew tip', last, 7);
      return null;
    },
    update() {},
    state: () => ({ read, last }),
    dispose: () => disposeTree(group),
  };
}

function aquarium(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const t = LIVING_POINTS.aquarium;
  const colours = [PAL.orange, PAL.butter, PAL.sky, PAL.coral, '#7FD4FF', PAL.white, PAL.orange];
  const fish = colours.map((c, i) => {
    const f = new Piece();
    f.ball(0.04, 0, 0, 0, c, [0.5, 0.8, 1.3], 10);
    f.cone(0.035, 0.05, 0, 0, -0.05, c, 6, { rx: Math.PI / 2 });
    f.ball(0.006, 0.018, 0.012, 0.03, PAL.ink, [1, 1, 1], 6);
    f.ball(0.006, -0.018, 0.012, 0.03, PAL.ink, [1, 1, 1], 6);
    group.add(f.bake().group);
    return {
      g: f.group,
      phase: i * 1.7,
      speed: 0.4 + (i % 3) * 0.15,
      y: t.y0 + 0.08 + ((i * 0.37) % 1) * (t.y1 - t.y0 - 0.16),
      dir: i % 2 ? 1 : -1,
    };
  });
  const bubbles = new Puffs(PUFFS.fishBubbles);
  bubbles.points.position.set(t.x0 + 0.12, t.y0 + 0.04, -0.08);
  bubbles.active = true;
  group.add(bubbles.points);
  const flakes = new Puffs(PUFFS.flakes);
  flakes.points.position.set(0, t.y1 - 0.02, 0);
  group.add(flakes.points);
  let fed = 0;
  let clock = 0;
  return {
    group,
    aim: box(s),
    label: () => 'Feed the fish',
    use() {
      fed = 8;
      flakes.burst(12);
      env.sfx.play('drop', 0.4);
      return null;
    },
    update(dt, f) {
      if (f.dist > 18) return;
      clock += dt * (f.reduced ? 0.25 : 1);
      if (fed > 0) fed -= dt;
      const span = (t.x1 - t.x0) / 2 - 0.08;
      for (const fi of fish) {
        const u = clock * fi.speed + fi.phase;
        const x = Math.sin(u) * span * fi.dir;
        const z = Math.cos(u * 0.7) * ((t.z1 - t.z0) / 2 - 0.05) * 0.6;
        const y = fed > 0 ? t.y1 - 0.06 + Math.sin(u * 3) * 0.02 : fi.y + Math.sin(u * 1.3) * 0.03;
        const prev = fi.g.position.clone();
        fi.g.position.set(x, fi.g.position.y + (y - fi.g.position.y) * Math.min(1, dt * 2), z);
        const dx = fi.g.position.x - prev.x;
        const dz = fi.g.position.z - prev.z;
        if (Math.abs(dx) + Math.abs(dz) > 1e-5) fi.g.rotation.y = Math.atan2(dx, dz);
      }
      bubbles.update(dt);
      flakes.update(dt);
      env.sfx.loop(`aqua:${s.uid}`, 'bubbles', loudness(f.dist, 4) * 0.25);
    },
    state: () => ({ fed: fed > 0, fish: fish.length }),
    dispose: () => {
      env.sfx.loop(`aqua:${s.uid}`, 'bubbles', 0);
      bubbles.dispose();
      flakes.dispose();
      disposeTree(group);
    },
  };
}

function fireplace(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const fp = LIVING_POINTS.fire;
  const flameMat = (c: string): MeshBasicMaterial =>
    owned(
      new MeshBasicMaterial({
        color: new Color(c),
        transparent: true,
        opacity: 0.9,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
  const flames: Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const outer = new Mesh(
      new ConeGeometry(0.09 - (i % 2) * 0.02, 0.36 - (i % 3) * 0.06, 8, 1, true),
      flameMat(i % 2 ? '#FF9A3C' : '#FFC24A'),
    );
    outer.position.set(fp.x - fp.w / 2 + 0.1 + i * ((fp.w - 0.2) / 4), fp.y + 0.2, fp.z - 0.05);
    flames.push(outer);
    group.add(outer);
  }
  const core = new Mesh(new PlaneGeometry(fp.w * 0.8, 0.25), flameMat('#FF7A2A'));
  core.position.set(fp.x, fp.y + 0.1, fp.z + 0.02);
  group.add(core);
  const embers = new Puffs(PUFFS.embers);
  embers.points.position.set(fp.x, fp.y + 0.15, fp.z - 0.05);
  group.add(embers.points);
  const warmth = new Mesh(new CircleGeometry(1.1, 24), flameMat('#FF9A3C'));
  warmth.rotation.x = -Math.PI / 2;
  warmth.position.set(0, 0.09, 0.55);
  (warmth.material as MeshBasicMaterial).opacity = 0.16;
  group.add(warmth);
  let lit = false;
  let k = 0;
  let t = 0;
  return {
    group,
    aim: box(s, 1.2),
    label: () => (lit ? 'Put the fire out' : 'Light a fire'),
    use() {
      lit = !lit;
      env.sfx.play(lit ? 'whoosh' : 'click', 0.7);
      return null;
    },
    update(dt, f) {
      t += dt;
      k += ((lit ? 1 : 0) - k) * Math.min(1, dt * 1.5);
      const vis = k > 0.02;
      for (const [i, fl] of flames.entries()) {
        fl.visible = vis;
        const flick = f.reduced
          ? 1
          : 0.8 + Math.sin(t * (7 + i * 1.3) + i) * 0.15 + Math.sin(t * 13 + i * 2) * 0.08;
        fl.scale.set(k, k * flick, k);
      }
      core.visible = vis;
      (core.material as MeshBasicMaterial).opacity = 0.7 * k;
      warmth.visible = vis;
      (warmth.material as MeshBasicMaterial).opacity =
        0.14 * k * (f.reduced ? 1 : 0.9 + Math.sin(t * 9) * 0.1);
      embers.active = lit && !f.reduced;
      embers.update(dt);
      env.sfx.loop(`fire:${s.uid}`, 'crackle', lit ? loudness(f.dist, 9) : 0);
    },
    state: () => ({ lit }),
    dispose: () => {
      env.sfx.loop(`fire:${s.uid}`, 'crackle', 0);
      embers.dispose();
      disposeTree(group);
    },
  };
}

function clock(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const pv = LIVING_POINTS.pendulum;
  const pend = new Piece();
  pend.box(0.012, 0.62, 0.006, 0, -0.62, 0, PAL.brass);
  pend.cyl(0.07, 0.07, 0.015, 0, -0.66, 0, PAL.brass, 20, { rx: Math.PI / 2 });
  pend.bake();
  pend.group.position.set(pv.x, pv.y, pv.z - 0.03);
  group.add(pend.group);
  let t = 0;
  let lastHour = new Date().getHours();
  return {
    group,
    aim: box(s),
    label: () => 'Check the time',
    use() {
      env.sfx.play('chime');
      env.note.show('Grandfather clock', `It is ${clockWords(new Date())}.`, 3.5);
      return null;
    },
    update(dt, f) {
      t += dt;
      if (!f.reduced) pend.group.rotation.z = Math.sin(t * Math.PI) * 0.14;
      const h = new Date().getHours();
      if (h !== lastHour) {
        lastHour = h;
        if (f.dist < 14) env.sfx.play('chime', loudness(f.dist, 14));
      }
    },
    state: () => ({ swing: pend.group.rotation.z }),
    dispose: () => disposeTree(group),
  };
}

function fountain(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const ft = OUTDOOR_POINTS.fountain;
  const waterMat = owned(
    new MeshBasicMaterial({
      color: new Color('#BFE6F4'),
      transparent: true,
      opacity: 0.55,
      side: DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const sheets: Mesh[] = [];
  // a falling curtain from each upper bowl's lip to the bowl below
  for (let i = 1; i < ft.bowls.length; i++) {
    const b = ft.bowls[i]!;
    const below = ft.bowls[i - 1]!;
    const h = b.y - below.y;
    const sheet = new Mesh(new CylinderGeometry(b.r + 0.02, b.r + 0.07, h, 28, 1, true), waterMat);
    sheet.position.y = below.y + h / 2 + 0.02;
    sheets.push(sheet);
    group.add(sheet);
  }
  const jet = new Puffs({
    ...PUFFS.stream,
    vel: [0, 1.0, 0],
    accel: [0, -4, 0],
    area: [0.01, 0, 0.01],
    spread: [0.06, 0.15, 0.06],
    life: 0.5,
    count: 20,
  });
  jet.points.position.set(0, ft.spout + 0.04, 0);
  group.add(jet.points);
  const ringMat = owned(
    new MeshBasicMaterial({
      color: new Color('#EAF8FF'),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const ripples = [0, 1, 2].map((i) => {
    const r = new Mesh(new RingGeometry(0.9, 1, 32), ringMat.clone());
    owned(r.material as MeshBasicMaterial);
    r.rotation.x = -Math.PI / 2;
    r.position.y = ft.bowls[0]!.y - 0.05;
    r.userData.phase = i / 3;
    group.add(r);
    return r;
  });
  let on = true;
  let t = 0;
  return {
    group,
    aim: box(s),
    label: () => (on ? 'Turn the fountain off' : 'Turn the fountain on'),
    use() {
      on = !on;
      env.sfx.play('click');
      return null;
    },
    update(dt, f) {
      if (f.dist > 30) return;
      t += dt * (f.reduced ? 0.3 : 1);
      for (const sh of sheets) sh.visible = on;
      waterMat.opacity = 0.45 + Math.sin(t * 5) * 0.08;
      jet.active = on;
      jet.update(dt);
      for (const r of ripples) {
        r.visible = on;
        const u = (t * 0.5 + (r.userData.phase as number)) % 1;
        const rad = 0.25 + u * 0.4;
        r.scale.set(rad, rad, 1);
        (r.material as MeshBasicMaterial).opacity = 0.5 * (1 - u);
      }
      env.sfx.loop(`fountain:${s.uid}`, 'water', on ? loudness(f.dist, 9) * 0.7 : 0);
    },
    state: () => ({ on }),
    dispose: () => {
      env.sfx.loop(`fountain:${s.uid}`, 'water', 0);
      jet.dispose();
      disposeTree(group);
    },
  };
}

function hotTub(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const tb = OUTDOOR_POINTS.hotTub;
  const bubbles = new Puffs({ ...PUFFS.bubbles, area: [tb.r * 0.65, 0, tb.r * 0.65] });
  bubbles.points.position.set(0, tb.y, 0);
  group.add(bubbles.points);
  const steam = new Puffs({ ...PUFFS.bigSteam, area: [tb.r * 0.6, 0, tb.r * 0.6] });
  steam.points.position.set(0, tb.y + 0.15, 0);
  group.add(steam.points);
  let jets = false;
  return {
    group,
    aim: box(s),
    label: () => (jets ? 'Turn the jets off' : 'Start the jets'),
    use() {
      jets = !jets;
      env.sfx.play('click');
      return null;
    },
    update(dt, f) {
      if (f.dist > 30 && !jets) return;
      bubbles.active = jets;
      // a warm tub steams in the cool evening even without the jets
      steam.active = jets || f.night > 0.4;
      steam.rate = jets ? 1 : 0.4;
      bubbles.update(dt);
      steam.update(dt);
      env.sfx.loop(`tub:${s.uid}`, 'bubbles', jets ? loudness(f.dist, 10) : 0);
    },
    state: () => ({ jets }),
    dispose: () => {
      env.sfx.loop(`tub:${s.uid}`, 'bubbles', 0);
      bubbles.dispose();
      steam.dispose();
      disposeTree(group);
    },
  };
}

function grill(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const g = OUTDOOR_POINTS.grill;
  const coals = new Mesh(
    new CircleGeometry(0.25, 24),
    owned(
      new MeshBasicMaterial({
        color: new Color('#FF6A2A'),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    ),
  );
  coals.rotation.x = -Math.PI / 2;
  coals.position.set(g.x, g.y - 0.03, g.z);
  group.add(coals);
  const patties = new Piece();
  for (const [x, z] of [
    [-0.08, -0.06],
    [0.09, 0.02],
    [-0.02, 0.1],
  ] as const)
    patties.cyl(0.055, 0.055, 0.025, x, 0, z, PAL.darkWood, 14);
  patties.bake();
  patties.group.position.set(g.x, g.y + 0.012, g.z);
  patties.group.visible = false;
  group.add(patties.group);
  const smoke = new Puffs(PUFFS.smoke);
  smoke.points.position.set(g.x, g.y + 0.1, g.z);
  group.add(smoke.points);
  let cooking = 0;
  return {
    group,
    aim: box(s),
    label: () => (cooking > 0 ? 'Grilling…' : 'Fire up the grill'),
    use() {
      if (cooking > 0) return null;
      cooking = 30;
      env.sfx.play('whoosh', 0.7);
      env.note.show('Kettle grill', 'Burgers on. Give them half a minute.', 3);
      return null;
    },
    update(dt, f) {
      if (cooking > 0) {
        cooking -= dt;
        if (cooking <= 0)
          env.note.show('Kettle grill', 'Done: perfect grill marks. Dinner is served.', 4);
      }
      const on = cooking > 0;
      const m = coals.material as MeshBasicMaterial;
      m.opacity += ((on ? 0.85 : 0) - m.opacity) * Math.min(1, dt * 2);
      coals.visible = m.opacity > 0.02;
      patties.group.visible = on;
      smoke.active = on;
      smoke.update(dt);
      env.sfx.loop(`grill:${s.uid}`, 'sizzle', on ? loudness(f.dist, 9) : 0);
    },
    state: () => ({ cooking: cooking > 0 }),
    dispose: () => {
      env.sfx.loop(`grill:${s.uid}`, 'sizzle', 0);
      smoke.dispose();
      disposeTree(group);
    },
  };
}

function fading<T extends BufferGeometry>(g: T, strength: (x: number, y: number) => number): T {
  const p = g.getAttribute('position');
  const c: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const f = Math.max(0, Math.min(1, strength(p.getX(i), p.getY(i))));
    c.push(f, f, f);
  }
  g.setAttribute('color', new Float32BufferAttribute(c, 3));
  return g;
}

function vehicle(s: BehaviorSpec, env: GadgetEnv): Behavior {
  const group = new Group();
  const v = VEHICLE_POINTS[s.itemId] as VehiclePoints;
  const bike = v.voice === 'bell';
  const beamMat = owned(
    new MeshBasicMaterial({
      color: new Color('#FFF3CF'),
      transparent: true,
      opacity: 0.22,
      vertexColors: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    }),
  );
  const lensMat = owned(new MeshBasicMaterial({ color: new Color('#FFFBEA'), toneMapped: false }));
  const beams = v.heads.map(([x, y, z]) => {
    const beam = new Mesh(
      fading(new ConeGeometry(0.9, 4.2, 18, 6, true), (_x, y) => ((y + 2.1) / 4.2) ** 1.5),
      beamMat,
    );
    // a cone lying forward from the lamp, its tip at the lamp
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(x, y - 0.12, z + 2.1);
    const lens = new Mesh(new CircleGeometry(0.11, 16), lensMat);
    lens.position.set(x, y - 0.05, z + 0.012);
    lens.scale.set(bike ? 0.4 : 1.2, bike ? 0.4 : 0.55, 1);
    group.add(beam, lens);
    return { beam, lens };
  });
  const pool = new Mesh(
    fading(new CircleGeometry(1.4, 24), (x, y) => 1 - Math.hypot(x, y) / 1.4),
    owned(
      new MeshBasicMaterial({
        color: new Color('#FFF3CF'),
        vertexColors: true,
        transparent: true,
        opacity: 0.36,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    ),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.scale.set(1, 1.6, 1);
  pool.position.set(0, 0.06, (v.heads[0]?.[2] ?? 1) + 2.4);
  group.add(pool);
  const tailMat = owned(
    new MeshBasicMaterial({
      color: new Color('#FF5A4A'),
      toneMapped: false,
      transparent: true,
      opacity: 0.9,
    }),
  );
  const tails = v.tails.map(([x, y, z]) => {
    const m = new Mesh(new CircleGeometry(0.09, 12), tailMat);
    m.position.set(x, y - 0.04, z - 0.02);
    m.rotation.y = Math.PI;
    // (on the lamp, never past the corner of the body)
    m.scale.set(bike ? 1.4 : 0.75, 0.5, 1);
    group.add(m);
    return m;
  });
  const exhaust = v.exhaust ? new Puffs(PUFFS.exhaust) : null;
  if (exhaust && v.exhaust) {
    exhaust.points.position.set(v.exhaust[0], v.exhaust[1], v.exhaust[2]);
    group.add(exhaust.points);
  }
  let inside = false;
  let paused = false;
  let lights = false;
  let honks = 0;
  /** An agent is at the wheel */
  let agent: AgentRun | null = null;
  let lit = false;
  let dist = Infinity;
  const show = (): void => {
    const on = lights || agent?.lights === true;
    for (const b of beams) {
      b.beam.visible = on;
      b.lens.visible = on;
    }
    pool.visible = on;
    for (const t of tails) t.visible = inside || paused || agent !== null;
  };
  show();
  let run: { speed: number; load: number } | null = null;
  let revs = 1;
  const engine =
    v.voice === 'electric' || v.voice === 'cart'
      ? 'electric'
      : v.voice === 'bell'
        ? null
        : 'engine';
  return {
    group,
    aim: box(s, s.height),
    label: () => (agent ? 'Ask for it back' : bike || v.voice === 'scooter' ? 'Ride' : 'Drive'),
    use() {
      inside = true;
      run = null;
      revs = 1;
      if (paused) paused = false;
      else if (engine) env.sfx.play('start', 0.8);
      else env.sfx.play('bell', 0.6);
      show();
      return { x: v.seat.x, z: v.seat.z, surface: v.seat.y, yaw: 0, pose: 'sit' };
    },
    seatedPrompt: () => ({
      key: 'E',
      text: bike
        ? 'Hop off · R Ring the bell · L Light'
        : `Get out · L Lights ${lights ? 'off' : 'on'} · R Horn`,
    }),
    key(k) {
      if (!inside) return false;
      if (k === 'l') {
        lights = !lights;
        env.sfx.play('click');
        show();
        return true;
      }
      if (k === 'r') {
        honks++;
        env.sfx.play(bike ? 'bell' : v.voice === 'cart' || v.voice === 'scooter' ? 'beep' : 'horn');
        return true;
      }
      return false;
    },
    drive(d) {
      run = d;
    },
    agent(d) {
      const was = agent;
      agent = d;
      // (the same object every frame: what is lit is remembered here)
      if (!!was === !!d && lit === (d?.lights ?? false)) return;
      lit = d?.lights ?? false;
      if (!was) revs = 1;
      if (!was !== !d) {
        const near = loudness(dist, 18);
        if (!d) env.sfx.play('door', near * (bike ? 0.15 : 0.5));
        else if (engine) env.sfx.play('start', near * 0.5);
      }
      show();
    },
    pause() {
      paused = true;
      inside = false;
      run = null;
      show();
    },
    leave() {
      inside = false;
      paused = false;
      lights = false;
      run = null;
      env.sfx.play('door', bike ? 0.2 : 0.7);
      show();
    },
    update(dt, f) {
      dist = f.dist;
      if (engine) {
        const now = run ?? agent;
        // three gears for a petrol engine (the revs drop as it changes up), one long pull for an
        // electric one
        const pace = Math.min(0.999, now?.speed ?? 0);
        const gear = engine === 'electric' ? pace : pace * 0.45 + ((pace * 3) % 1) * 0.55;
        const goal = 1 + gear * 1.9 + (now?.load ?? 0) * 0.25;
        revs += (goal - revs) * Math.min(1, dt * 7);
        const loud = (v.voice === 'sport' ? 0.75 : 0.55) + (now?.load ?? 0) * 0.2 + pace * 0.15;
        // (somebody else's drive is heard from where you stand, and softly)
        const heard = inside ? 1 : agent ? 0.5 * loudness(f.dist, 28) : 0;
        env.sfx.loop(`car:${s.uid}`, engine, loud * heard, revs);
      }
      if (exhaust) {
        exhaust.active = (inside || (agent !== null && f.dist < 20)) && !f.reduced;
        exhaust.update(dt);
      }
    },
    state: () => ({ inside, lights, honks, agent: agent !== null }),
    dispose: () => {
      env.sfx.loop(`car:${s.uid}`, 'engine', 0);
      exhaust?.dispose();
      disposeTree(group);
    },
  };
}

export function makeBehavior(
  spec: BehaviorSpec,
  env: GadgetEnv,
  lie: { x: number; y: number; z: number; yaw: number } | null,
): Behavior {
  switch (spec.kind) {
    case 'coffee':
      return coffee(spec, env);
    case 'jukebox':
      return jukebox(spec, env);
    case 'statusBoard':
      return statusBoard(spec, env);
    case 'monitors':
      return monitors(spec, env);
    case 'fridge':
      return fridge(spec, env);
    case 'bath':
      return bath(spec, env);
    case 'shower':
      return shower(spec, env);
    case 'vacuum':
      return vacuum(spec, env);
    case 'pet':
      return pet(spec, env);
    case 'claw':
      return claw(spec, env);
    case 'telescope':
      return telescope(spec, env);
    case 'sleep':
      return sleep(spec, env, lie);
    case 'piano':
      return piano(spec, env);
    case 'tips':
      return tips(spec, env);
    case 'aquarium':
      return aquarium(spec, env);
    case 'fireplace':
      return fireplace(spec, env);
    case 'clock':
      return clock(spec, env);
    case 'fountain':
      return fountain(spec, env);
    case 'hotTub':
      return hotTub(spec, env);
    case 'grill':
      return grill(spec, env);
    case 'vehicle':
      return vehicle(spec, env);
  }
}
