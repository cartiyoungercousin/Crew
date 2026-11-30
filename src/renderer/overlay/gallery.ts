// A developer tool, not part of desk mode

import { Simulation } from './sim/Simulation';
import {
  GESTURES,
  POSE_IDS,
  type GestureId,
  type PoseId,
  type PropKind,
  type AttachSlot,
} from './sim/vocab';
import { BuddyStage } from './scene/BuddyStage';

const COLORS = [
  '#f28b82',
  '#f6b26b',
  '#e8c547',
  '#7cc9a2',
  '#74b9e8',
  '#8e9bea',
  '#c19be0',
  '#ee8fb8',
];

interface Hold {
  prop?: [PropKind, AttachSlot];
  upper?: PoseId;
  swing?: number;
}

const HOLDS: Partial<Record<PoseId, Hold>> = {
  sit_type: { prop: ['laptop', 'lap'] },
  sit_fish: { prop: ['rod', 'hands'] },
  sit_chat: { prop: ['mug', 'handR'] },
  flag: { prop: ['flag', 'handR'] },
  press: {},
  globe: {},
  read_stand: { prop: ['book', 'hands'] },
  juggle: { prop: ['juggle', 'hands'] },
  fold_plane: { prop: ['plane', 'hands'] },
  dangle: { swing: 0.5 },
  carry: {},
};

export function startGallery(root: HTMLElement): void {
  document.documentElement.style.background = '#efe3d0';
  document.body.style.background = '#efe3d0';
  const params = new URLSearchParams(location.search);
  const mode = params.get('gallery') === 'gestures' ? 'gestures' : 'poses';
  const characters = (params.get('character') ?? '').split(',').filter(Boolean);
  const only = (params.get('ids') ?? '').split(',').filter(Boolean);
  const all: string[] = mode === 'gestures' ? Object.keys(GESTURES) : [...POSE_IDS];
  const ids = only.length ? all.filter((id) => only.includes(id)) : all;
  const cols = Math.min(Number(params.get('cols')) || 8, ids.length);
  const cellW = 190;
  const cellH = 190;
  const rows = Math.ceil(ids.length / cols);
  const width = cols * cellW;
  const height = rows * cellH;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = `width:${width}px;height:${height}px;display:block`;
  root.appendChild(canvas);
  const stage = new BuddyStage({ canvas, width, height, pixelRatio: 2, clearColor: 0xefe3d0 });
  const sim = new Simulation({ width, height, seed: 3, hourOf: () => 12 });
  // The world unit follows the height; override so the gallery minis are a comfortable size
  const labels: HTMLElement[] = [];
  const holder = document.createElement('div');
  holder.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;pointer-events:none;font:11px monospace;color:#4a3b32`;
  root.appendChild(holder);
  ids.forEach((id, i) => {
    const b = sim.addBuddy({
      id,
      name: id,
      color: COLORS[i % COLORS.length]!,
      characterId: characters.length ? characters[i % characters.length]! : null,
    });
    b.size = 92;
    const col = i % cols;
    const row = Math.floor(i / cols);
    b.x = col * cellW + cellW / 2;
    b.y = row * cellH + cellH * 0.88;
    b.pop = 1;
    b.depth = 0;
    b.yaw = b.yawTarget = 0.7;
    b.dir = 1;
    b.minX = -1000;
    b.maxX = 99999;
    const label = document.createElement('div');
    label.textContent = id;
    label.style.cssText = `position:absolute;left:${col * cellW + 4}px;top:${row * cellH + 4}px`;
    holder.appendChild(label);
    labels.push(label);
  });
  const arrange = (yawDeg: number) => {
    ids.forEach((id, i) => {
      const b = sim.buddies.get(id)!;
      b.yaw = b.yawTarget = (yawDeg * Math.PI) / 180;
      if (mode === 'poses') {
        const hold = HOLDS[id as PoseId] ?? {};
        b.pose = id as PoseId;
        b.poseAmount = 0.8;
        b.upper = hold.upper ?? null;
        b.swing = hold.swing ?? 0;
        const row = Math.floor(i / cols);
        b.y = row * cellH + cellH * 0.88;
        if (id === 'dangle') b.y = row * cellH + cellH * 0.45;
        if (id === 'dangle') b.held = true;
        if (id === 'jump_up' || id === 'jump_down') b.y = row * cellH + cellH * 0.7;
      }
    });
  };
  const addProps = () => {
    for (const p of [...sim.props]) sim.removeProp(p);
    if (mode !== 'poses') return;
    ids.forEach((id) => {
      const hold = HOLDS[id as PoseId];
      const b = sim.buddies.get(id)!;
      if (hold?.prop) sim.spawnProp(hold.prop[0], { a: 1, scale: 1 }, b, hold.prop[1]);
    });
  };
  addProps();
  let t = 0;
  const frame = (dt: number) => {
    t += dt;
    for (const b of sim.order) {
      sim.time = t;
      if (mode === 'poses') {
        b.poseT += dt;
        b.phase = (b.phase + dt) % 1;
        if (b.pose === 'dangle') {
          b.tilt = Math.sin(t * 3) * 0.25;
          b.swing = Math.sin(t * 3 - 0.8) * 0.5;
        }
      }
    }
    for (const p of sim.props) p.t += dt;
    stage.sync(sim, dt, null);
    stage.render(sim);
  };
  const api = {
    shot(tSeconds: number, yawDeg = 40): void {
      arrange(yawDeg);
      for (const b of sim.order) {
        b.poseT = 0;
        b.gesture = null;
      }
      t = 0;
      // run the animators up to tSeconds in small steps so the cross-fades finish
      const steps = Math.max(6, Math.round(tSeconds / 0.02));
      if (mode === 'gestures') {
        for (const id of ids) sim.buddies.get(id)!.play(id as GestureId);
      }
      for (let i = 0; i < 12; i++) frame(0.02);
      for (let i = 0; i < steps; i++) frame(tSeconds / steps);
    },
    ids,
    sim,
  };
  (window as unknown as { __gallery: typeof api }).__gallery = api;
  api.shot(0.5);
}
