import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  SphereGeometry,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { settingsStore } from '../../shared/settingsStore';
import { onWindowSilent, windowSilent } from '../../shared/windowSight';
import { sliderGain } from '../../office/audio/audioConfig';
import type { OpenSpec } from './openables';
import { at, colored } from './pieces';

const SOFT = [
  '#E9C46A',
  '#F4A261',
  '#E76F51',
  '#2A9D8F',
  '#8AB17D',
  '#94B0DA',
  '#F28B82',
  '#6D597A',
];
const pick = <T>(list: readonly T[], i: number): T =>
  list[((i % list.length) + list.length) % list.length] as T;

class Bag {
  readonly list: BufferGeometry[] = [];
  box(w: number, h: number, d: number, x: number, y: number, z: number, c: string, ry = 0): void {
    this.list.push(colored(at(new BoxGeometry(w, h, d), x, y, z, 0, ry), c));
  }
  cyl(r: number, h: number, x: number, y: number, z: number, c: string, rx = 0, rz = 0): void {
    this.list.push(colored(at(new CylinderGeometry(r, r, h, 10), x, y, z, rx, 0, rz), c));
  }
  ball(
    r: number,
    x: number,
    y: number,
    z: number,
    c: string,
    s: [number, number, number] = [1, 1, 1],
  ): void {
    this.list.push(colored(at(new SphereGeometry(r, 8, 6), x, y, z, 0, 0, 0, s), c));
  }
  merge(): BufferGeometry | null {
    return this.list.length ? mergeGeometries(this.list) : null;
  }
}

export interface OpeningParts {
  moving: BufferGeometry | null;
  inside: BufferGeometry | null;
  /** The pivot in the item frame (the moving part's origin) */
  pivot: { x: number; y: number; z: number };
}

function drawerThings(b: Bag, spec: OpenSpec, w: number, d: number, y: number, seed: number): void {
  const zc = -d / 2;
  switch (spec.holds) {
    case 'socks':
      for (let i = 0; i < 6; i++)
        b.ball(
          0.03,
          -w / 2 + 0.06 + (i % 3) * ((w - 0.12) / 2),
          y + 0.025,
          zc + (i < 3 ? -d * 0.2 : d * 0.2),
          pick(SOFT, seed + i),
          [1.3, 0.8, 1],
        );
      break;
    case 'cutlery':
      b.box(w - 0.06, 0.012, d - 0.06, 0, y + 0.006, zc, '#C9A15B');
      for (let i = 0; i < 4; i++)
        b.box(0.015, 0.006, d * 0.6, -w / 4 + i * (w / 8), y + 0.015, zc, '#D8D2C8');
      break;
    default:
      // papers and a few pens and a tin
      for (let i = 0; i < 3; i++)
        b.box(
          Math.min(0.21, w - 0.06),
          0.006,
          Math.min(0.28, d - 0.05),
          (i - 1) * 0.008,
          y + 0.003 + i * 0.006,
          zc,
          i === 2 ? '#FFFFFF' : '#F4ECE0',
          (i - 1) * 0.08,
        );
      b.cyl(0.006, 0.13, w * 0.3, y + 0.03, zc - d * 0.15, pick(SOFT, seed), 0, Math.PI / 2);
      b.cyl(0.006, 0.12, w * 0.3, y + 0.03, zc + d * 0.1, pick(SOFT, seed + 3), 0, Math.PI / 2);
      b.cyl(0.035, 0.03, -w * 0.32, y + 0.015, zc + d * 0.2, '#C8553D', Math.PI / 2);
  }
}

/** The things on a shelf inside a cupboard, a few centimetres proud of the face (frame */
function shelfThings(
  b: Bag,
  spec: OpenSpec,
  w: number,
  y: number,
  z: number,
  row: number,
  seed: number,
): void {
  const n = Math.max(2, Math.floor(w / 0.12));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.07 + i * ((w - 0.14) / Math.max(1, n - 1));
    const k = seed + row * 5 + i;
    switch (spec.holds) {
      case 'plates':
        if (row % 2 === 0) b.box(0.18, 0.008 * 6, 0.07, x * 0.6, y + 0.024, z, '#FFF9EE');
        else b.cyl(0.035, 0.09, x, y + 0.045, z, pick(['#74B9E8', '#FFF1D6', '#F28B82'], k));
        if (row % 2 === 0) i = n;
        break;
      case 'pans':
        b.cyl(
          0.06,
          0.07,
          x * 0.5,
          y + 0.035,
          z + 0.015,
          pick(['#2F2A28', '#C8553D', '#D8D2C8'], k),
        );
        b.box(0.035, 0.08, 0.04, -w * 0.32, y + 0.04, z, '#8DC27A');
        i = n;
        break;
      case 'food': {
        const kind = k % 4;
        if (kind === 0)
          b.box(0.07, 0.16, 0.06, x, y + 0.08, z, pick(['#FFFFFF', '#F6D06F', '#74B9E8'], k));
        else if (kind === 1)
          b.cyl(0.03, 0.18, x, y + 0.09, z, pick(['#8DC27A', '#E84A4A', '#F28B4B'], k));
        else if (kind === 2)
          b.ball(0.035, x, y + 0.035, z, pick(['#E84A4A', '#F28B4B', '#8DC27A'], k));
        else b.box(0.09, 0.05, 0.06, x, y + 0.025, z, pick(['#F2DC9B', '#F28B82', '#FFF1D6'], k));
        break;
      }
      case 'clothes':
        b.box(0.07, 0.62, 0.075, x, y - 0.36, z, pick(SOFT, k));
        b.box(0.08, 0.012, 0.06, x, y - 0.03, z, '#5E3F2C');
        break;
      case 'toys':
        if (k % 3 === 0) b.ball(0.05, x, y + 0.05, z, pick(SOFT, k));
        else
          b.box(
            0.03 + (k % 2) * 0.01,
            0.2 + (k % 3) * 0.02,
            0.07,
            x,
            y + 0.1,
            z,
            pick(SOFT, k + 2),
          );
        break;
      case 'tray':
        b.box(w - 0.1, 0.012, 0.06, 0, y + 0.006, z, '#D8D2C8');
        for (let c = 0; c < 4; c++)
          b.cyl(0.025, 0.012, -w / 3 + c * (w / 4.5), y + 0.018, z, '#D9A05B');
        i = n;
        break;
      default:
        b.box(0.05, 0.12, 0.06, x, y + 0.06, z, pick(SOFT, k));
    }
  }
}

// The parts of one opening (see the file comment). `seed` varies what is in it.
export function openingParts(spec: OpenSpec, seed: number): OpeningParts {
  const w = spec.x1 - spec.x0;
  const h = spec.y1 - spec.y0;
  const cx = (spec.x0 + spec.x1) / 2;
  const moving = new Bag();
  const inside = new Bag();
  if (spec.kind === 'drawer') {
    // pivot: the middle of the drawer's front edge, on the face; the box runs back into the body
    const d = spec.depth;
    const inner = '#E2C08F';
    moving.box(w + 0.01, h + 0.006, 0.022, 0, h / 2, 0.011, spec.color);
    moving.box(0.09, 0.016, 0.02, 0, h * 0.55, 0.03, '#C9A15B');
    moving.box(0.012, h - 0.03, d, -w / 2 + 0.012, (h - 0.03) / 2 + 0.01, -d / 2, inner);
    moving.box(0.012, h - 0.03, d, w / 2 - 0.012, (h - 0.03) / 2 + 0.01, -d / 2, inner);
    moving.box(w - 0.02, 0.01, d, 0, 0.015, -d / 2, '#C9A16E');
    moving.box(w - 0.02, h - 0.03, 0.012, 0, (h - 0.03) / 2 + 0.01, -d + 0.006, inner);
    drawerThings(moving, spec, w - 0.04, d - 0.03, 0.02, seed);
    return { moving: moving.merge(), inside: null, pivot: { x: cx, y: spec.y0, z: spec.face } };
  }
  // the inside the door uncovers, on the face: the back, a dark rim, shelves and their things
  const fridge = spec.holds === 'food';
  const oven = spec.holds === 'tray';
  const back = fridge ? '#EEF6FA' : oven ? '#2B2522' : '#D9B98C';
  const rim = fridge ? '#BFD3DC' : oven ? '#151110' : '#6B4A32';
  const f = spec.face;
  inside.box(w - 0.02, h - 0.02, 0.004, cx, spec.y0 + h / 2, f + 0.002, back);
  const t = 0.035;
  inside.box(w - 0.02, t, 0.008, cx, spec.y1 - 0.01 - t / 2, f + 0.004, rim);
  inside.box(w - 0.02, t * 0.6, 0.008, cx, spec.y0 + 0.01 + t * 0.3, f + 0.004, rim);
  inside.box(t, h - 0.02, 0.008, spec.x0 + 0.01 + t / 2, spec.y0 + h / 2, f + 0.004, rim);
  inside.box(t, h - 0.02, 0.008, spec.x1 - 0.01 - t / 2, spec.y0 + h / 2, f + 0.004, rim);
  if (spec.holds === 'clothes') {
    inside.cyl(0.012, w - 0.06, cx, spec.y1 - 0.08, f + 0.05, '#C9A15B', 0, Math.PI / 2);
    const hung = new Bag();
    shelfThings(hung, spec, w - 0.08, spec.y1 - 0.08, f + 0.05, 0, seed);
    for (const g of hung.list) inside.list.push(g.translate(cx, 0, 0));
  } else {
    const shelves = oven ? 1 : Math.max(1, Math.round(h / 0.32));
    for (let i = 0; i < shelves; i++) {
      const y = spec.y0 + 0.03 + (i * (h - 0.06)) / shelves + (oven ? h * 0.35 : 0);
      inside.box(
        w - 0.06,
        0.014,
        0.08,
        cx,
        y,
        f + 0.04,
        fridge ? '#DDEFF6' : oven ? '#8E8579' : '#C9A16E',
      );
      const things = new Bag();
      shelfThings(things, spec, w - 0.1, y + 0.007, f + 0.05, i, seed);
      for (const g of things.list) inside.list.push(g.translate(cx, 0, 0));
    }
  }
  if (spec.kind === 'flap') {
    // the oven door: hinged along its bottom edge; a glass window and a bar handle near its top
    moving.box(w + 0.02, h, spec.depth, 0, h / 2, spec.depth / 2, spec.color);
    moving.box(w * 0.78, h * 0.45, 0.004, 0, h * 0.5, spec.depth + 0.002, '#1E1B1A');
    moving.cyl(0.012, w * 0.8, 0, h - 0.05, spec.depth + 0.035, '#D8D2C8', 0, Math.PI / 2);
    moving.box(0.02, 0.02, 0.035, -w * 0.36, h - 0.05, spec.depth + 0.017, '#D8D2C8');
    moving.box(0.02, 0.02, 0.035, w * 0.36, h - 0.05, spec.depth + 0.017, '#D8D2C8');
    return { moving: moving.merge(), inside: inside.merge(), pivot: { x: cx, y: spec.y0, z: f } };
  }
  // a door: hinged on its side; the panel runs from the hinge (x 0) toward the other edge
  const dir = spec.hinge === 'right' ? -1 : 1;
  const panelX = (dir * w) / 2;
  moving.box(w, h, spec.depth, panelX, h / 2, spec.depth / 2, spec.color);
  // the door's own inside: a little lighter, with shelves on a fridge door
  moving.box(w - 0.06, h - 0.06, 0.004, panelX, h / 2, -0.002, fridge ? '#EEF6FA' : '#D9B98C');
  if (fridge)
    for (let i = 0; i < 3; i++) {
      const y = 0.25 + i * 0.42;
      moving.box(w - 0.1, 0.06, 0.07, panelX, y, -0.035, '#DDEFF6');
      moving.cyl(
        0.03,
        0.2,
        panelX - dir * 0.15,
        y + 0.12,
        -0.04,
        pick(['#FFFFFF', '#F6D06F', '#8DC27A'], seed + i),
      );
      moving.cyl(
        0.028,
        0.16,
        panelX,
        y + 0.1,
        -0.04,
        pick(['#E84A4A', '#74B9E8', '#F28B4B'], seed + i + 1),
      );
    }
  const hx = dir * (w - 0.06);
  if (fridge) moving.box(0.025, 0.4, 0.04, hx, h * 0.62, spec.depth + 0.02, '#D8D2C8');
  else
    moving.box(
      0.018,
      0.1,
      0.025,
      hx,
      h * (spec.holds === 'clothes' ? 0.42 : 0.7),
      spec.depth + 0.012,
      '#C9A15B',
    );
  return {
    moving: moving.merge(),
    inside: inside.merge(),
    pivot: { x: dir > 0 ? spec.x0 : spec.x1, y: spec.y0, z: f },
  };
}

export class TvChannel {
  readonly texture: CanvasTexture;
  private readonly g: CanvasRenderingContext2D | null;
  private t = 0;
  private acc = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 144;
    this.g = c.getContext('2d');
    this.texture = new CanvasTexture(c);
    this.draw();
  }

  update(dt: number): void {
    this.t += dt;
    this.acc += dt;
    if (this.acc < 1 / 12) return;
    this.acc = 0;
    this.draw();
  }

  private draw(): void {
    const g = this.g;
    if (!g) return;
    const t = this.t;
    const day = 0.5 + 0.5 * Math.sin(t * 0.12);
    const sky = g.createLinearGradient(0, 0, 0, 144);
    sky.addColorStop(0, day > 0.3 ? '#7EC8E3' : '#2C3E6B');
    sky.addColorStop(1, day > 0.3 ? '#FCE6C1' : '#6B5B95');
    g.fillStyle = sky;
    g.fillRect(0, 0, 256, 144);
    // the sun or the moon
    g.fillStyle = day > 0.3 ? '#FFD27A' : '#F4ECE0';
    g.beginPath();
    g.arc(200, 34 + (1 - day) * 10, 14, 0, Math.PI * 2);
    g.fill();
    // clouds drifting
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 3; i++) {
      const x = ((t * (8 + i * 4) + i * 110) % 330) - 40;
      const y = 22 + i * 14;
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      g.arc(x + 11, y - 4, 11, 0, Math.PI * 2);
      g.arc(x + 24, y, 8, 0, Math.PI * 2);
      g.fill();
    }
    // three layers of hills, the nearer the faster
    const hills: [string, number, number, number][] = [
      ['#8DC27A', 96, 14, 10],
      ['#6FA36B', 108, 10, 22],
      ['#4B8A5B', 122, 8, 40],
    ];
    for (const [col, base, amp, speed] of hills) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, 144);
      for (let x = 0; x <= 256; x += 8) g.lineTo(x, base - amp * Math.sin((x + t * speed) * 0.035));
      g.lineTo(256, 144);
      g.fill();
    }
    // a little character hopping along the nearest hill
    const hop = Math.abs(Math.sin(t * 4)) * 14;
    const cy = 122 - 8 * Math.sin((96 + t * 40) * 0.035) - 12 - hop;
    g.fillStyle = '#F28B82';
    g.beginPath();
    g.arc(96, cy, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2F2A28';
    g.fillRect(99, cy - 3, 2, 3);
    g.fillRect(94, cy - 3, 2, 3);
    // the badge
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(8, 8, 46, 14);
    g.fillStyle = '#FFFFFF';
    g.font = 'bold 10px sans-serif';
    g.fillText('CREW TV', 12, 19);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

// the running water's look: a soft stripe texture that scrolls down the stream.
export function waterTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    for (let y = 0; y < 64; y++) {
      const k = 0.55 + 0.45 * Math.sin((y / 64) * Math.PI * 6);
      g.fillStyle = `rgba(${Math.round(150 + 90 * k)},${Math.round(205 + 45 * k)},255,${0.75 + 0.25 * k})`;
      g.fillRect(0, y, 8, 1);
    }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = 1000; // RepeatWrapping
  return t;
}

export class WaterSound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private readonly unwatch = onWindowSilent(() => this.setNearness(0));
  running = false;

  private level(): number {
    if (settingsStore.get('audio.muted')) return 0;
    return (
      sliderGain(settingsStore.get('audio.master')) * sliderGain(settingsStore.get('audio.sfx'))
    );
  }

  start(): void {
    if (this.running || typeof AudioContext === 'undefined') return;
    try {
      this.ctx ??= new AudioContext();
    } catch {
      return;
    }
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = n.getChannelData(0);
    let seed = 99;
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      last = last * 0.6 + (seed / 4294967296 - 0.5) * 0.4;
      d[i] = last;
    }
    const src = ctx.createBufferSource();
    src.buffer = n;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1400;
    band.Q.value = 0.7;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    src.connect(band);
    band.connect(this.out);
    this.out.connect(ctx.destination);
    src.start();
    this.src = src;
    this.running = true;
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    const ctx = this.ctx;
    const out = this.out;
    const src = this.src;
    if (ctx && out) {
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
      window.setTimeout(() => {
        try {
          src?.stop();
        } catch {
          // already stopped
        }
        out.disconnect();
      }, 500);
    }
    this.out = null;
    this.src = null;
  }

  setNearness(k: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    const hidden = windowSilent();
    this.out.gain.setTargetAtTime(
      hidden ? 0 : this.level() * 0.22 * Math.max(0, Math.min(1, k)),
      ctx.currentTime,
      0.1,
    );
  }

  dispose(): void {
    this.unwatch();
    this.stop();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
