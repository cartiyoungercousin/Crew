import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SURFACE } from '../../../shared/theme/sceneTokens';
import { seeded } from '../paintKit';
import {
  CABLES,
  CABLE_RADIUS,
  PENS,
  PEN_CUP,
  STICKY_COLOURS,
  STICKY_PAD,
  type DeskPoint,
} from '../deskDressing';

export const CLUTTER_COLOURS = {
  books: ['#C8735A', '#6F8FAF', '#8DAA7B', '#E3B75A', '#9C7BA8', '#D9A0A0', '#5F7D74', '#B5835A'],
  pages: '#F4EBD9',
  mugs: ['#F2EDE4', '#E8B9A2', '#9FB8C9', '#E9D27A'],
  coffee: '#6B4630',
  cork: '#C9A06E',
  duck: '#F2CF5B',
  beak: '#E88E3C',
  ink: '#3B3438',
  apples: ['#D2604B', '#9CBF5A'],
  stem: '#6B4A2E',
  leaf: '#6FA35F',
  soil: '#6E5440',
  headphones: '#3E3A40',
  cushion: '#5A5560',
  phones: ['#34323A', '#E6A79B', '#A9C4B8'],
  robot: '#B9C3CC',
  robotDark: '#5B6A78',
  robotEye: '#7FD1E8',
  fan: '#EDE6DA',
  fanBlade: '#B8C9D1',
  tin: ['#7A9A86', '#B9675A'],
  tinLid: '#C9A15A',
  cable: '#2B2B31',
  powerCable: '#6A615A',
  strip: '#E9E4DA',
  plug: '#3A3A40',
  notebooks: ['#3F5D73', '#B5543F', '#E0C27A', '#6E8B5E'],
  band: '#2E2A2A',
  pen: '#2F4A6B',
  penCups: ['#6C7F8F', '#C98F6B', '#8FA88A', '#E7DCC8'],
  stickies: ['#F2D45C', '#EE9AA6', '#9ED3C4', '#F6B98A', '#C9B8EC'],
} as const;

export interface Part {
  shape: 'box' | 'cyl' | 'ball' | 'torus' | 'ico';
  dims: readonly number[];
  at: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number];
  colour: string;
}

export interface Piece {
  name: string;
  zone: ZoneId;
  parts: Part[];
}

export type ZoneId = 'behind' | 'corner' | 'far' | 'lamp' | 'near' | 'edge' | 'floor';

export interface Zone {
  x: number;
  z: number;
  rect: { x0: number; x1: number; z0: number; z1: number };
  maxHeight: number;
  scale: number;
}

export const ZONES: Record<Exclude<ZoneId, 'edge' | 'floor'>, Zone> = {
  behind: {
    x: 0.165,
    z: 1.81,
    rect: { x0: 0.11, x1: 0.23, z0: 1.7, z1: 1.92 },
    maxHeight: 0.055,
    scale: 1,
  },
  corner: {
    x: 0.2,
    z: 3.02,
    rect: { x0: 0.11, x1: 0.3, z0: 2.95, z1: 3.09 },
    maxHeight: 0.12,
    scale: 1.35,
  },
  far: {
    x: 0.57,
    z: 2.99,
    rect: { x0: 0.4, x1: 0.73, z0: 2.9, z1: 3.09 },
    maxHeight: 0.1,
    scale: 1.12,
  },
  lamp: {
    x: 0.405,
    z: 1.47,
    rect: { x0: 0.34, x1: 0.47, z0: 1.32, z1: 1.64 },
    maxHeight: 0.09,
    scale: 1.18,
  },
  near: {
    x: 0.885,
    z: 1.385,
    rect: { x0: 0.79, x1: 0.98, z0: 1.3, z1: 1.47 },
    maxHeight: 0.2,
    scale: 1.35,
  },
};

export const DESK_TAKEN: readonly {
  name: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}[] = [
  { name: 'monitor', x0: 0.25, x1: 0.48, z0: 1.92, z1: 2.5 },
  { name: 'hands', x0: 0.53, x1: 1.0, z0: 1.76, z1: 2.64 },
  { name: 'lamp', x0: 0.08, x1: 0.33, z0: 1.3, z1: 1.68 },
  { name: 'tray', x0: 0.48, x1: 0.76, z0: 1.24, z1: 1.6 },
  { name: 'nameplate', x0: 0.9, x1: 1.0, z0: 1.49, z1: 1.95 },
  { name: 'gauge', x0: 0.25, x1: 0.35, z0: 2.58, z1: 2.7 },
  { name: 'light', x0: 0.23, x1: 0.37, z0: 2.78, z1: 2.94 },
  { name: 'penCup', x0: 0.165, x1: 0.235, z0: 2.685, z1: 2.755 },
  { name: 'sticky', x0: 0.46, x1: 0.58, z0: 2.7, z1: 2.82 },
  { name: 'papers', x0: 0.74, x1: 0.98, z0: 2.66, z1: 2.98 },
  { name: 'touch', x0: 0.8, x1: 1.0, z0: 2.9, z1: 3.1 },
];

type Rng = () => number;
const pick = <T>(list: readonly T[], rng: Rng): T =>
  list[Math.floor(rng() * list.length) % list.length]!;

/** A book lying flat: the cover, and the page block showing at the fore edge (the spine faces -x) */
function book(
  parts: Part[],
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw: number,
  colour: string,
): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  parts.push({ shape: 'box', dims: [d, h, w], at: [x, y + h / 2, z], rot: [0, yaw, 0], colour });
  // the pages poke 3 mm out of the fore edge (+x before the turn), set in from the covers
  const off = 0.003;
  parts.push({
    shape: 'box',
    dims: [d, h * 0.62, w - 0.008],
    at: [x + c * off, y + h / 2, z - s * off],
    rot: [0, yaw, 0],
    colour: CLUTTER_COLOURS.pages,
  });
}

function bookStack(zone: Zone, n: number, rng: Rng, maxH = zone.maxHeight): Piece {
  const parts: Part[] = [];
  let y = 0;
  const colours = [...CLUTTER_COLOURS.books].sort(() => rng() - 0.5);
  for (let i = 0; i < n; i++) {
    const h = 0.016 + rng() * 0.008;
    if (y + h > maxH) break;
    const w = 0.13 - i * 0.01 - rng() * 0.008;
    const d = 0.086 - i * 0.005 - rng() * 0.006;
    const yaw = (rng() - 0.5) * 0.3;
    book(
      parts,
      zone.x + (rng() - 0.5) * 0.008,
      y,
      zone.z + (rng() - 0.5) * 0.01,
      w,
      h,
      d,
      yaw,
      colours[i % colours.length]!,
    );
    y += h;
  }
  return { name: 'books', zone: 'behind', parts };
}

function notebook(zone: Zone, rng: Rng): Piece {
  const yaw = (rng() - 0.5) * 0.24 + Math.PI / 2;
  const colour = pick(CLUTTER_COLOURS.notebooks, rng);
  const parts: Part[] = [
    {
      shape: 'box',
      dims: [0.13, 0.012, 0.092],
      at: [zone.x, 0.006, zone.z],
      rot: [0, yaw, 0],
      colour,
    },
    // the elastic band across it, a hair proud of the cover
    {
      shape: 'box',
      dims: [0.006, 0.0132, 0.0926],
      at: [zone.x + Math.cos(yaw) * 0.045, 0.0066, zone.z - Math.sin(yaw) * 0.045],
      rot: [0, yaw, 0],
      colour: CLUTTER_COLOURS.band,
    },
    // a pen lying across it
    {
      shape: 'cyl',
      dims: [0.0045, 0.0045, 0.1],
      at: [zone.x, 0.0175, zone.z],
      rot: [Math.PI / 2, 0, yaw + 0.5],
      colour: CLUTTER_COLOURS.pen,
    },
  ];
  return { name: 'notebook', zone: 'behind', parts };
}

function mug(zone: Zone, rng: Rng): Piece {
  const colour = pick(CLUTTER_COLOURS.mugs, rng);
  const yaw = rng() * Math.PI * 2;
  const { x, z } = zone;
  return {
    name: 'mug',
    zone: 'near',
    parts: [
      {
        shape: 'cyl',
        dims: [0.046, 0.046, 0.005],
        at: [x, 0.0025, z],
        colour: CLUTTER_COLOURS.cork,
      },
      { shape: 'cyl', dims: [0.033, 0.03, 0.078], at: [x, 0.005 + 0.039, z], colour },
      {
        shape: 'cyl',
        dims: [0.029, 0.029, 0.002],
        at: [x, 0.074, z],
        colour: CLUTTER_COLOURS.coffee,
      },
      {
        shape: 'torus',
        dims: [0.021, 0.0065, Math.PI * 2],
        at: [x + Math.cos(yaw) * 0.036, 0.046, z - Math.sin(yaw) * 0.036],
        rot: [0, yaw, 0],
        colour,
      },
    ],
  };
}

function duck(zone: Zone, rng: Rng): Piece {
  const yaw = rng() * Math.PI * 2;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const { x, z } = zone;
  const along = (k: number): [number, number] => [x + c * k, z - s * k];
  const [hx, hz] = along(0.016);
  const [bx, bz] = along(0.035);
  const [tx, tz] = along(-0.026);
  return {
    name: 'duck',
    zone: 'behind',
    parts: [
      {
        shape: 'ball',
        dims: [0.024],
        at: [x, 0.017, z],
        scale: [1.25, 0.72, 1],
        rot: [0, yaw, 0],
        colour: CLUTTER_COLOURS.duck,
      },
      {
        shape: 'ball',
        dims: [0.008],
        at: [tx, 0.026, tz],
        scale: [1.4, 0.8, 1],
        rot: [0, yaw, 0],
        colour: CLUTTER_COLOURS.duck,
      },
      { shape: 'ball', dims: [0.0145], at: [hx, 0.038, hz], colour: CLUTTER_COLOURS.duck },
      {
        shape: 'box',
        dims: [0.014, 0.004, 0.012],
        at: [bx - c * 0.004, 0.035, bz + s * 0.004],
        rot: [0, yaw, 0],
        colour: CLUTTER_COLOURS.beak,
      },
      {
        shape: 'ball',
        dims: [0.0028],
        at: [hx + c * 0.009 - s * 0.007, 0.042, hz - s * 0.009 - c * 0.007],
        colour: CLUTTER_COLOURS.ink,
      },
      {
        shape: 'ball',
        dims: [0.0028],
        at: [hx + c * 0.009 + s * 0.007, 0.042, hz - s * 0.009 + c * 0.007],
        colour: CLUTTER_COLOURS.ink,
      },
    ],
  };
}

function apple(zone: Zone, rng: Rng): Piece {
  const { x, z } = zone;
  const colour = pick(CLUTTER_COLOURS.apples, rng);
  return {
    name: 'apple',
    zone: 'lamp',
    parts: [
      { shape: 'ball', dims: [0.027], at: [x, 0.025, z], scale: [1, 0.9, 1], colour },
      {
        shape: 'cyl',
        dims: [0.0022, 0.0028, 0.016],
        at: [x, 0.054, z],
        rot: [0.2, 0, 0.15],
        colour: CLUTTER_COLOURS.stem,
      },
      {
        shape: 'ball',
        dims: [0.008],
        at: [x + 0.008, 0.056, z],
        scale: [1.5, 0.35, 0.8],
        rot: [0, 0.6, 0.4],
        colour: CLUTTER_COLOURS.leaf,
      },
    ],
  };
}

function succulent(zone: Zone, rng: Rng): Piece {
  const { x, z } = zone;
  const parts: Part[] = [
    { shape: 'cyl', dims: [0.032, 0.025, 0.038], at: [x, 0.019, z], colour: SURFACE.terracotta },
    { shape: 'cyl', dims: [0.028, 0.028, 0.003], at: [x, 0.0365, z], colour: CLUTTER_COLOURS.soil },
  ];
  const n = 6;
  const turn = rng() * Math.PI;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * Math.PI * 2;
    parts.push({
      shape: 'ball',
      dims: [0.011],
      at: [x + Math.cos(a) * 0.014, 0.046, z + Math.sin(a) * 0.014],
      scale: [1.5, 0.75, 0.85],
      rot: [0, -a, 0.55],
      colour: i % 2 ? SURFACE.leafLight : SURFACE.leafDark,
    });
  }
  parts.push({
    shape: 'ball',
    dims: [0.009],
    at: [x, 0.054, z],
    scale: [1, 1.2, 1],
    colour: SURFACE.leafLight,
  });
  return { name: 'succulent', zone: 'corner', parts };
}

function headphones(zone: Zone, rng: Rng): Piece {
  // the band bows toward the papers side
  const x = zone.x;
  const z = zone.z + 0.003;
  const yaw = (rng() - 0.5) * 0.45;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const cup = (k: number): [number, number, number] => [x - s * k, 0.011, z - c * k];
  return {
    name: 'headphones',
    zone: 'far',
    parts: [
      // the band lies flat, an arc from cup to cup
      {
        shape: 'torus',
        dims: [0.052, 0.0072, Math.PI],
        at: [x, 0.008, z],
        rot: [-Math.PI / 2, 0, yaw - Math.PI / 2],
        colour: CLUTTER_COLOURS.headphones,
      },
      {
        shape: 'cyl',
        dims: [0.027, 0.027, 0.02],
        at: cup(0.052),
        colour: CLUTTER_COLOURS.headphones,
      },
      {
        shape: 'cyl',
        dims: [0.027, 0.027, 0.02],
        at: cup(-0.052),
        colour: CLUTTER_COLOURS.headphones,
      },
      {
        shape: 'cyl',
        dims: [0.021, 0.021, 0.003],
        at: [cup(0.052)[0], 0.0215, cup(0.052)[2]],
        colour: CLUTTER_COLOURS.cushion,
      },
      {
        shape: 'cyl',
        dims: [0.021, 0.021, 0.003],
        at: [cup(-0.052)[0], 0.0215, cup(-0.052)[2]],
        colour: CLUTTER_COLOURS.cushion,
      },
    ],
  };
}

function phone(zone: Zone, rng: Rng): Piece {
  const yaw = (rng() - 0.5) * 0.6;
  return {
    name: 'phone',
    zone: 'lamp',
    parts: [
      {
        shape: 'box',
        dims: [0.068, 0.009, 0.135],
        at: [zone.x, 0.0045, zone.z],
        rot: [0, yaw, 0],
        colour: pick(CLUTTER_COLOURS.phones, rng),
      },
      // the camera bump (it lies face down)
      {
        shape: 'box',
        dims: [0.022, 0.003, 0.022],
        at: [
          zone.x - 0.016 * Math.cos(yaw) + 0.045 * Math.sin(yaw),
          0.0105,
          zone.z + 0.016 * Math.sin(yaw) + 0.045 * Math.cos(yaw),
        ],
        rot: [0, yaw, 0],
        colour: CLUTTER_COLOURS.ink,
      },
    ],
  };
}

function paperBalls(zone: Zone, n: number, rng: Rng): Piece {
  const parts: Part[] = [];
  for (let i = 0; i < n; i++) {
    const r = 0.015 + rng() * 0.006;
    const a = rng() * Math.PI * 2;
    const k = i === 0 ? 0 : 0.035;
    parts.push({
      shape: 'ico',
      dims: [r],
      at: [zone.x + Math.cos(a) * k * 0.6, r * 0.9, zone.z + Math.sin(a) * k],
      rot: [rng() * 3, rng() * 3, rng() * 3],
      colour: SURFACE.paper,
    });
  }
  return { name: 'paper balls', zone: 'far', parts };
}

function robot(zone: Zone, rng: Rng): Piece {
  const { x, z } = zone;
  const yaw = -Math.PI / 2 + (rng() - 0.5) * 0.7; // it looks toward the camera's side of the desk
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const face = (k: number, side: number, y: number): [number, number, number] => [
    x + c * k - s * side,
    y,
    z - s * k - c * side,
  ];
  const C = CLUTTER_COLOURS;
  return {
    name: 'robot',
    zone: 'corner',
    parts: [
      {
        shape: 'box',
        dims: [0.032, 0.036, 0.04],
        at: [x, 0.018, z],
        rot: [0, yaw, 0],
        colour: C.robot,
      },
      {
        shape: 'box',
        dims: [0.03, 0.026, 0.036],
        at: [x, 0.05, z],
        rot: [0, yaw, 0],
        colour: C.robot,
      },
      {
        shape: 'box',
        dims: [0.004, 0.012, 0.026],
        at: face(0.0165, 0, 0.05),
        rot: [0, yaw, 0],
        colour: C.robotDark,
      },
      { shape: 'ball', dims: [0.0035], at: face(0.0185, 0.007, 0.051), colour: C.robotEye },
      { shape: 'ball', dims: [0.0035], at: face(0.0185, -0.007, 0.051), colour: C.robotEye },
      { shape: 'cyl', dims: [0.0015, 0.0015, 0.016], at: [x, 0.071, z], colour: C.robotDark },
      { shape: 'ball', dims: [0.0045], at: [x, 0.081, z], colour: C.tinLid },
      {
        shape: 'box',
        dims: [0.008, 0.024, 0.008],
        at: face(0, 0.025, 0.022),
        rot: [0, yaw, 0],
        colour: C.robotDark,
      },
      {
        shape: 'box',
        dims: [0.008, 0.024, 0.008],
        at: face(0, -0.025, 0.022),
        rot: [0, yaw, 0],
        colour: C.robotDark,
      },
    ],
  };
}

function teaTin(zone: Zone, rng: Rng): Piece {
  const { x, z } = zone;
  const colour = pick(CLUTTER_COLOURS.tin, rng);
  return {
    name: 'tea tin',
    zone: 'corner',
    parts: [
      { shape: 'cyl', dims: [0.026, 0.026, 0.07], at: [x, 0.035, z], colour },
      {
        shape: 'cyl',
        dims: [0.0275, 0.0275, 0.014],
        at: [x, 0.064, z],
        colour: CLUTTER_COLOURS.tinLid,
      },
      {
        shape: 'cyl',
        dims: [0.0262, 0.0262, 0.022],
        at: [x, 0.03, z],
        colour: CLUTTER_COLOURS.pages,
      },
    ],
  };
}

function fanBody(zone: Zone): Piece {
  const { x, z } = zone;
  const C = CLUTTER_COLOURS;
  return {
    name: 'fan',
    zone: 'near',
    parts: [
      { shape: 'cyl', dims: [0.042, 0.048, 0.016], at: [x, 0.008, z], colour: C.fan },
      { shape: 'cyl', dims: [0.008, 0.009, 0.09], at: [x, 0.06, z], colour: C.fan },
      {
        shape: 'cyl',
        dims: [0.02, 0.022, 0.04],
        at: [x - 0.012, FAN_HUB.y, z],
        rot: [0, 0, Math.PI / 2],
        colour: C.fan,
      },
      // the guard: a ring in front of the blades
      {
        shape: 'torus',
        dims: [0.062, 0.0028, Math.PI * 2],
        at: [FAN_HUB.x + 0.012, FAN_HUB.y, z],
        rot: [0, Math.PI / 2, 0],
        colour: C.fan,
      },
      {
        shape: 'torus',
        dims: [0.062, 0.0028, Math.PI * 2],
        at: [FAN_HUB.x - 0.012, FAN_HUB.y, z],
        rot: [0, Math.PI / 2, 0],
        colour: C.fan,
      },
    ],
  };
}

export const FAN_HUB = { x: ZONES.near.x + 0.012, y: 0.135, z: ZONES.near.z } as const;

export function fanBladesGeometry(): BufferGeometry {
  const parts: Part[] = [
    {
      shape: 'cyl',
      dims: [0.011, 0.011, 0.012],
      at: [0, 0, 0],
      rot: [0, 0, Math.PI / 2],
      colour: CLUTTER_COLOURS.fan,
    },
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    parts.push({
      shape: 'ball',
      dims: [0.025],
      at: [0, Math.sin(a) * 0.03, Math.cos(a) * 0.03],
      scale: [0.12, 1.25, 0.55],
      rot: [a, 0, 0],
      colour: CLUTTER_COLOURS.fanBlade,
    });
  }
  return mergeParts(parts, false);
}

/** A sticky note stuck to the desk's back edge (the face toward the camera), curling off a little */
function edgeNote(z: number, colour: string, tilt: number): Piece {
  return {
    name: 'edge note',
    zone: 'edge',
    parts: [
      {
        shape: 'box',
        dims: [0.002, 0.06, 0.06],
        at: [0.0965, -0.034, z],
        rot: [tilt, 0, 0.03],
        colour,
      },
    ],
  };
}

export const POWER_CABLE: readonly (readonly [number, number, number])[] = [
  [0.33, 0.012, 2.24],
  [0.2, 0.008, 2.27],
  [0.115, 0.007, 2.3],
  [0.094, -0.03, 2.31],
  [0.093, -0.3, 2.33],
  [0.095, -0.575, 2.36],
  [0.13, -0.594, 2.42],
  [0.2, -0.594, 2.47],
];
const STRIP_AT = { x: 0.24, z: 2.6 } as const;

function powerRun(): Piece {
  const y = -0.6; // the floor, from the desk top
  return {
    name: 'power strip',
    zone: 'floor',
    parts: [
      {
        shape: 'box',
        dims: [0.05, 0.028, 0.24],
        at: [STRIP_AT.x, y + 0.014, STRIP_AT.z],
        colour: CLUTTER_COLOURS.strip,
      },
      {
        shape: 'box',
        dims: [0.022, 0.03, 0.026],
        at: [STRIP_AT.x, y + 0.03, STRIP_AT.z - 0.07],
        colour: CLUTTER_COLOURS.plug,
      },
      {
        shape: 'box',
        dims: [0.022, 0.03, 0.026],
        at: [STRIP_AT.x, y + 0.03, STRIP_AT.z - 0.02],
        colour: CLUTTER_COLOURS.plug,
      },
      {
        shape: 'box',
        dims: [0.012, 0.006, 0.012],
        at: [STRIP_AT.x, y + 0.03, STRIP_AT.z + 0.09],
        colour: CLUTTER_COLOURS.apples[0],
      },
    ],
  };
}

// Draw a piece `zone.scale` times life size about the middle of its zone (it still stands on the
// desk
function scaleParts(parts: readonly Part[], zone: Zone): Part[] {
  const k = zone.scale;
  if (k === 1) return [...parts];
  return parts.map((p) => {
    // a torus's third number is its arc (an angle): it keeps it
    const dims =
      p.shape === 'torus' ? [p.dims[0]! * k, p.dims[1]! * k, p.dims[2]!] : p.dims.map((d) => d * k);
    return {
      ...p,
      dims,
      at: [zone.x + (p.at[0] - zone.x) * k, p.at[1] * k, zone.z + (p.at[2] - zone.z) * k] as const,
    };
  });
}

export const KIT_COUNT = 8;

export function clutterFor(slot: number): Piece[] {
  const kit = ((slot % KIT_COUNT) + KIT_COUNT) % KIT_COUNT;
  const rng = seeded(1013 + slot * 7919);
  const notes = CLUTTER_COLOURS.stickies;
  type Make = (zone: Zone, r: Rng) => Piece;
  // a piece is built for its zone and carries the zone's name (what the tests check it against)
  const at = (id: keyof typeof ZONES, make: Make): Piece => {
    const piece = make(ZONES[id], rng);
    return {
      ...piece,
      zone: id,
      parts: piece.name === 'fan' ? piece.parts : scaleParts(piece.parts, ZONES[id]),
    };
  };
  const books =
    (n: number): Make =>
    (zone, r) =>
      bookStack(zone, n, r);
  const balls =
    (n: number): Make =>
    (zone, r) =>
      paperBalls(zone, n, r);
  const fan: Make = (zone) => fanBody(zone);
  const out: Piece[] = [powerRun()];
  switch (kit) {
    case 0:
      out.push(
        at('behind', books(3)),
        at('lamp', duck),
        at('far', balls(1)),
        edgeNote(2.62, notes[0], 0.05),
      );
      break;
    case 1:
      out.push(
        at('behind', notebook),
        at('far', headphones),
        at('near', apple),
        at('corner', succulent),
      );
      break;
    case 2:
      out.push(
        at('behind', books(2)),
        at('corner', teaTin),
        at('lamp', phone),
        edgeNote(2.58, notes[2], -0.04),
        edgeNote(2.67, notes[1], 0.09),
      );
      break;
    case 3:
      out.push(at('corner', robot), at('near', mug), at('far', balls(3)), at('behind', duck));
      break;
    case 4:
      out.push(
        at('behind', books(3)),
        at('near', fan),
        at('lamp', apple),
        edgeNote(2.6, notes[3], 0.06),
      );
      break;
    case 5:
      out.push(at('behind', duck), at('far', notebook), at('corner', succulent), at('lamp', phone));
      break;
    case 6:
      out.push(
        at('far', headphones),
        at('behind', books(2)),
        at('lamp', apple),
        at('near', mug),
        edgeNote(2.64, notes[4], -0.07),
      );
      break;
    default:
      out.push(
        at('corner', robot),
        at('lamp', phone),
        at('near', mug),
        at('behind', notebook),
        at('far', balls(2)),
      );
  }
  return out;
}

export function hasFan(slot: number): boolean {
  return clutterFor(slot).some((p) => p.name === 'fan');
}

// The colours of this slot's pen cup and its sticky pad (so no two desks next to each other match).
export function deskTones(slot: number): { penCup: string; stickies: [string, string] } {
  const s = ((slot % 20) + 20) % 20;
  const cups = CLUTTER_COLOURS.penCups;
  const notes = CLUTTER_COLOURS.stickies;
  return {
    penCup: cups[s % cups.length]!,
    stickies: [notes[s % notes.length]!, notes[(s + 2) % notes.length]!],
  };
}

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();

function partGeometry(p: Part): BufferGeometry {
  const d = p.dims;
  switch (p.shape) {
    case 'box':
      return new BoxGeometry(d[0], d[1], d[2]);
    case 'cyl':
      return new CylinderGeometry(d[0], d[1], d[2], d[0]! > 0.02 ? 14 : 8);
    case 'ball':
      return new SphereGeometry(d[0], 10, 7);
    case 'torus':
      return new TorusGeometry(d[0], d[1], 5, 16, d[2]);
    case 'ico':
      return new IcosahedronGeometry(d[0], 0);
  }
}

export function mergeParts(parts: readonly Part[], shade = true, baseY = 0): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  for (const p of parts) {
    const g0 = partGeometry(p);
    const g = g0.toNonIndexed();
    g0.dispose();
    g.deleteAttribute('uv');
    _e.set(p.rot?.[0] ?? 0, p.rot?.[1] ?? 0, p.rot?.[2] ?? 0);
    _q.setFromEuler(_e);
    _p.set(p.at[0], p.at[1] + baseY, p.at[2]);
    _s.set(p.scale?.[0] ?? 1, p.scale?.[1] ?? 1, p.scale?.[2] ?? 1);
    _m.compose(_p, _q, _s);
    g.applyMatrix4(_m);
    _c.set(p.colour);
    const pos = g.getAttribute('position');
    const colours = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) - baseY;
      const k = shade ? 0.8 + 0.2 * Math.min(1, Math.max(0, h / 0.025)) : 1;
      colours[i * 3] = _c.r * k;
      colours[i * 3 + 1] = _c.g * k;
      colours[i * 3 + 2] = _c.b * k;
    }
    g.setAttribute('color', new Float32BufferAttribute(colours, 3));
    pieces.push(g);
  }
  const merged = mergeGeometries(pieces, false) ?? new BufferGeometry();
  for (const g of pieces) g.dispose();
  return merged;
}

function dressingParts(slot: number): Part[] {
  const tones = deskTones(slot);
  const parts: Part[] = [
    {
      shape: 'cyl',
      dims: [PEN_CUP.radius, PEN_CUP.radius * 0.86, PEN_CUP.height],
      at: [PEN_CUP.x, PEN_CUP.height / 2, PEN_CUP.z],
      colour: tones.penCup,
    },
  ];
  for (const pen of PENS) {
    parts.push({
      shape: 'cyl',
      dims: [0.0045, 0.0045, pen.length],
      at: [PEN_CUP.x, PEN_CUP.height * 0.55 + pen.length * 0.35, PEN_CUP.z],
      rot: [pen.lean[0], 0, pen.lean[1]],
      colour: pen.colour,
    });
  }
  const colours = slot === 0 ? STICKY_COLOURS : tones.stickies;
  colours.forEach((colour, i) => {
    const yaw = STICKY_PAD.yaw + i * 0.28;
    const lx = i * 0.006;
    const lz = i * 0.004;
    const c = Math.cos(STICKY_PAD.yaw);
    const s = Math.sin(STICKY_PAD.yaw);
    parts.push({
      shape: 'box',
      dims: [STICKY_PAD.size, 0.004, STICKY_PAD.size],
      at: [STICKY_PAD.x + c * lx + s * lz, 0.002 + i * 0.004, STICKY_PAD.z - s * lx + c * lz],
      rot: [0, yaw, 0],
      colour,
    });
  });
  return parts;
}

function tube(
  path: readonly (readonly [number, number, number])[],
  baseY: number,
  segments: number,
  radius = CABLE_RADIUS,
  colour: string = CLUTTER_COLOURS.cable,
): BufferGeometry {
  const curve = new CatmullRomCurve3(path.map((p) => new Vector3(p[0], p[1] + baseY, p[2])));
  const g0 = new TubeGeometry(curve, segments, radius, 4, false);
  const g = g0.toNonIndexed();
  g0.dispose();
  g.deleteAttribute('uv');
  _c.set(colour);
  const n = g.getAttribute('position').count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([_c.r, _c.g, _c.b], i * 3);
  g.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return g;
}

export function buildClutterGeometry(slot: number, deskTopY: number): BufferGeometry {
  const parts = [...dressingParts(slot), ...clutterFor(slot).flatMap((p) => p.parts)];
  const solid = mergeParts(parts, true, deskTopY);
  const cables: BufferGeometry[] = CABLES.map((path: readonly DeskPoint[]) =>
    tube(
      path.map((p) => [p.x, CABLE_RADIUS, p.z] as const),
      deskTopY,
      18,
    ),
  );
  // the power cable is softer than the desk cables
  cables.push(tube(POWER_CABLE, deskTopY, 28, 0.0042, CLUTTER_COLOURS.powerCable));
  const merged = mergeGeometries([solid, ...cables], false);
  for (const c of cables) c.dispose();
  if (!merged) return solid;
  solid.dispose();
  return merged;
}

export function pieceOnDesk(
  desk: { x: number; z: number; yaw: number },
  pieces: readonly { x: number; y: number; z: number }[],
  deskTopY: number,
): boolean {
  const c = Math.cos(desk.yaw);
  const s = Math.sin(desk.yaw);
  for (const p of pieces) {
    if (Math.abs(p.y - deskTopY) > 0.08) continue;
    const dx = p.x - desk.x;
    const dz = p.z - desk.z;
    // world to the desk's frame (the inverse of a turn about y by `yaw`)
    const lx = c * dx - s * dz;
    const lz = s * dx + c * dz;
    if (lx >= 0.05 && lx <= 1.05 && lz >= 1.25 && lz <= 3.15) return true;
  }
  return false;
}
