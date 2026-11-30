import type { Mesh } from 'three';
import { PAL, Piece, glow, shade } from '../kit';
import type { ModelBuilder } from '../registry';

const TINT = '#4E6680';

export interface VehiclePoints {
  seat: { x: number; y: number; z: number };
  heads: [number, number, number][];
  tails: [number, number, number][];
  exhaust: [number, number, number] | null;
  // What it sounds like.
  voice: 'petrol' | 'classic' | 'electric' | 'sport' | 'cart' | 'bell' | 'scooter';
  eye?: [number, number, number];
  /** You see who is driving (no roof, or no glass round them) */
  open?: boolean;
  fork?: { hub: [number, number, number]; head: [number, number, number] };
}

export const VEHICLE_POINTS: Record<string, VehiclePoints> = {
  carCompact: {
    seat: { x: -0.36, y: 0.52, z: -0.12 },
    heads: [
      [-0.6, 0.62, 1.72],
      [0.6, 0.62, 1.72],
    ],
    tails: [
      [-0.68, 0.72, -1.74],
      [0.68, 0.72, -1.74],
    ],
    exhaust: [0.5, 0.2, -1.76],
    voice: 'petrol',
  },
  carClassic: {
    seat: { x: -0.4, y: 0.5, z: -0.5 },
    heads: [
      [-0.68, 0.66, 2.2],
      [0.68, 0.66, 2.2],
    ],
    tails: [
      [-0.78, 0.72, -2.24],
      [0.78, 0.72, -2.24],
    ],
    exhaust: [0.55, 0.22, -2.26],
    voice: 'classic',
  },
  carElectricSuv: {
    seat: { x: -0.45, y: 0.72, z: -0.14 },
    heads: [
      [-0.78, 0.88, 2.21],
      [0.78, 0.88, 2.21],
    ],
    tails: [
      [-0.85, 1.0, -2.22],
      [0.85, 1.0, -2.22],
    ],
    exhaust: null,
    voice: 'electric',
  },
  carSports: {
    seat: { x: -0.38, y: 0.32, z: -0.45 },
    heads: [
      [-0.72, 0.52, 2.06],
      [0.72, 0.52, 2.06],
    ],
    tails: [
      [-0.78, 0.66, -2.1],
      [0.78, 0.66, -2.1],
    ],
    exhaust: [0.35, 0.2, -2.12],
    voice: 'sport',
    open: true,
  },
  golfCart: {
    seat: { x: -0.25, y: 0.62, z: -0.1 },
    heads: [
      [-0.38, 0.6, 1.2],
      [0.38, 0.6, 1.2],
    ],
    tails: [
      [-0.5, 0.55, -1.22],
      [0.5, 0.55, -1.22],
    ],
    exhaust: null,
    voice: 'cart',
    open: true,
  },
  bicycle: {
    seat: { x: 0, y: 0.82, z: -0.28 },
    heads: [[0, 0.82, 0.78]],
    tails: [[0, 0.66, -0.82]],
    exhaust: null,
    voice: 'bell',
    open: true,
    fork: { hub: [0, 0.33, 0.55], head: [0, 0.82, 0.38] },
  },
  moped: {
    seat: { x: 0, y: 0.7, z: -0.25 },
    heads: [[0, 1.05, 0.56]],
    tails: [[0, 0.72, -0.84]],
    exhaust: [0.2, 0.22, -0.72],
    voice: 'scooter',
    open: true,
    fork: { hub: [0, 0.2, 0.55], head: [0, 1.06, 0.4] },
  },
  // the kit's cars (their seats are the kit's own seat points, the lamps measured on the models)
  carHatchback: {
    seat: { x: -0.41, y: 0.54, z: 0.1 },
    eye: [0, 1.22, 0.75],
    heads: [
      [-0.6, 0.74, 1.97],
      [0.6, 0.74, 1.97],
    ],
    tails: [
      [-0.62, 0.8, -1.98],
      [0.62, 0.8, -1.98],
    ],
    exhaust: [0.45, 0.3, -1.98],
    voice: 'petrol',
  },
  carLuxurySuv: {
    seat: { x: -0.47, y: 0.68, z: 0.1 },
    eye: [0, 1.42, 0.8],
    heads: [
      [-0.72, 0.86, 1.97],
      [0.72, 0.86, 1.97],
    ],
    tails: [
      [-0.74, 0.92, -1.98],
      [0.74, 0.92, -1.98],
    ],
    exhaust: [0.5, 0.32, -1.98],
    voice: 'petrol',
  },
  carRaceFuture: {
    seat: { x: 0, y: 0.36, z: -0.1 },
    eye: [0, 0.98, 0.55],
    heads: [
      [-0.5, 0.52, 1.85],
      [0.5, 0.52, 1.85],
    ],
    tails: [
      [-0.55, 0.62, -1.85],
      [0.55, 0.62, -1.85],
    ],
    exhaust: null,
    voice: 'electric',
  },
  carSedan: {
    seat: { x: -0.47, y: 0.68, z: 0.05 },
    eye: [0, 1.4, 0.75],
    heads: [
      [-0.7, 0.86, 1.76],
      [0.7, 0.86, 1.76],
    ],
    tails: [
      [-0.74, 0.9, -1.77],
      [0.74, 0.9, -1.77],
    ],
    exhaust: [0.5, 0.32, -1.77],
    voice: 'petrol',
  },
  carSportsSedan: {
    seat: { x: -0.41, y: 0.5, z: 0.05 },
    eye: [0, 1.2, 0.75],
    heads: [
      [-0.62, 0.74, 1.76],
      [0.62, 0.74, 1.76],
    ],
    tails: [
      [-0.64, 0.8, -1.77],
      [0.64, 0.8, -1.77],
    ],
    exhaust: [0.45, 0.3, -1.77],
    voice: 'sport',
  },
  carSuv: {
    seat: { x: -0.47, y: 0.72, z: 0.05 },
    eye: [0, 1.42, 0.8],
    heads: [
      [-0.7, 0.88, 1.87],
      [0.7, 0.88, 1.87],
    ],
    tails: [
      [-0.72, 0.94, -1.88],
      [0.72, 0.94, -1.88],
    ],
    exhaust: [0.5, 0.32, -1.88],
    voice: 'petrol',
  },
};

export function wheelName(z: number, side: number): string {
  return `wheel_${z > 0 ? 'f' : 'r'}${side > 0 ? 'l' : side < 0 ? 'r' : ''}`;
}

interface CarSpec {
  w: number;
  d: number;
  paint: string;
  seat?: string;
  wheelR: number;
  body: [number, number][];
  /** The greenhouse: [z, y] of the bottom front (windscreen base), top front, top rear, bottom rear */
  cabin: [[number, number], [number, number], [number, number], [number, number]] | null;
  /** How much narrower the greenhouse is than the body (each side) */
  tuck: number;
  wheelZ: [number, number];
  rim: string;
}

function clip(
  poly: [number, number][],
  axis: 0 | 1,
  value: number,
  keepAbove: boolean,
): [number, number][] {
  const inside = (p: [number, number]): boolean =>
    keepAbove ? p[axis] >= value : p[axis] <= value;
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as [number, number];
    const b = poly[(i + 1) % poly.length] as [number, number];
    const ia = inside(a);
    const ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (value - a[axis]) / (b[axis] - a[axis]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function body(
  p: Piece,
  outline: [number, number][],
  w: number,
  paint: string,
  well: { front: number; rear: number; floor: number },
): void {
  const nose = clip(outline, 0, well.front, true);
  const tail = clip(outline, 0, well.rear, false);
  const mid = clip(clip(outline, 0, well.front, false), 0, well.rear, true);
  if (nose.length > 2) p.profile(nose, w, 0, paint, 0.05);
  if (tail.length > 2) p.profile(tail, w, 0, paint, 0.05);
  const floor = clip(mid, 1, well.floor, false);
  if (floor.length > 2) p.profile(floor, w, 0, paint, 0.03);
  if (mid.length > 2)
    for (const s of [-1, 1]) p.profile(mid, 0.07, s * (w / 2 - 0.035), paint, 0.02);
  // the inside of the doors and the floor in a darker trim
  p.box(
    w - 0.16,
    0.02,
    well.front - well.rear - 0.04,
    0,
    well.floor - 0.005,
    (well.front + well.rear) / 2,
    PAL.charcoal,
  );
}

const HULL_INSET = 0.12;

function car(p: Piece, s: CarSpec, id: keyof typeof VEHICLE_POINTS): void {
  const v = VEHICLE_POINTS[id] as VehiclePoints;
  const hw = s.w / 2;
  const well = s.cabin
    ? { front: s.cabin[0][0] - 0.12, rear: s.cabin[3][0] + 0.08, floor: v.seat.y - 0.2 }
    : { front: 0.3, rear: -1.05, floor: v.seat.y - 0.16 };
  // (the hull is narrower than the car by the wheels' share
  body(p, s.body, s.w - HULL_INSET, s.paint, well);
  // dark wheel arches on the hull's sides and the wheels
  for (const z of s.wheelZ)
    for (const side of [-1, 1]) {
      p.rod(
        s.wheelR + 0.05,
        0.04,
        side * (hw - HULL_INSET / 2 - 0.01),
        s.wheelR + 0.06,
        z,
        PAL.ink,
        18,
      );
      p.part(wheelName(z, side), () =>
        p.wheel(s.wheelR, 0.24, side * (hw - 0.1), s.wheelR, z, s.rim),
      );
    }
  // the greenhouse: pillars, roof, one-sided glass
  if (s.cabin) {
    const [bf, tf, tr, br] = s.cabin;
    const gw = hw - s.tuck;
    const top = hw - s.tuck - 0.08;
    for (const side of [-1, 1]) {
      p.strut([side * gw, bf[1], bf[0]], [side * top, tf[1], tf[0]], 0.07, 0.07, s.paint, 0.02);
      p.strut([side * gw, br[1], br[0]], [side * top, tr[1], tr[0]], 0.1, 0.12, s.paint, 0.02);
      const midZ = (bf[0] + br[0]) / 2 - 0.05;
      p.strut(
        [side * gw, bf[1], midZ],
        [side * top, tf[1], (tf[0] + tr[0]) / 2 - 0.05],
        0.06,
        0.08,
        s.paint,
        0.02,
      );
    }
    p.box(
      top * 2 + 0.06,
      0.06,
      tf[0] - tr[0] + 0.06,
      0,
      tf[1] - 0.02,
      (tf[0] + tr[0]) / 2,
      s.paint,
      0.03,
    );
    // windscreen (faces forward and up), rear window, the side windows
    p.pane(
      [
        [-gw + 0.03, bf[1] + 0.01, bf[0]],
        [gw - 0.03, bf[1] + 0.01, bf[0]],
        [top - 0.02, tf[1] - 0.02, tf[0]],
        [-top + 0.02, tf[1] - 0.02, tf[0]],
      ],
      TINT,
    );
    p.pane(
      [
        [gw - 0.03, br[1] + 0.01, br[0]],
        [-gw + 0.03, br[1] + 0.01, br[0]],
        [-top + 0.02, tr[1] - 0.02, tr[0]],
        [top - 0.02, tr[1] - 0.02, tr[0]],
      ],
      TINT,
    );
    for (const side of [-1, 1]) {
      const pts: [number, number, number][] = [
        [side * (gw + 0.005), bf[1] + 0.02, br[0] + 0.05],
        [side * (gw + 0.005), bf[1] + 0.02, bf[0] - 0.05],
        [side * (top + 0.005), tf[1] - 0.04, tf[0] - 0.03],
        [side * (top + 0.005), tr[1] - 0.04, tr[0] + 0.03],
      ];
      p.pane(side < 0 ? pts : [pts[1]!, pts[0]!, pts[3]!, pts[2]!], TINT);
    }
  }
  // lights: headlamps, tail lamps
  for (const [x, y, z] of v.heads)
    p.box(0.3, 0.1, 0.05, x, y - 0.05, z - 0.02, glow('#FFF6DA'), 0.03);
  for (const [x, y, z] of v.tails)
    p.box(0.26, 0.08, 0.04, x, y - 0.04, z + 0.015, glow('#E8473F'), 0.02);
  // mirrors
  if (s.cabin)
    for (const side of [-1, 1]) {
      const [bf] = s.cabin;
      p.box(0.06, 0.03, 0.06, side * (hw - 0.02), bf[1] + 0.02, bf[0] - 0.12, PAL.ink);
      p.box(0.05, 0.1, 0.16, side * (hw + 0.03), bf[1] + 0.06, bf[0] - 0.12, s.paint, 0.03);
    }
  // inside: seats, the dashboard and the steering wheel (seen from the driver's seat)
  const seatY = v.seat.y;
  for (const x of [v.seat.x, -v.seat.x]) {
    p.box(0.46, 0.12, 0.48, x, seatY - 0.12, v.seat.z, s.seat ?? PAL.charcoal, 0.04);
    p.box(0.44, 0.58, 0.12, x, seatY - 0.06, v.seat.z - 0.3, s.seat ?? PAL.charcoal, 0.05, {
      rx: -0.2,
    });
  }
  if (s.cabin) {
    const [bf] = s.cabin;
    p.box(s.w - 0.3, 0.12, 0.34, 0, bf[1] - 0.16, bf[0] - 0.12, PAL.ink, 0.04);
    p.box(0.26, 0.05, 0.02, v.seat.x, bf[1] - 0.09, bf[0] - 0.3, glow('#7FD4FF', 'screen'), 0.01);
    p.ring(0.17, 0.018, v.seat.x, seatY + 0.24, v.seat.z + 0.48, PAL.ink, { rx: -0.25 });
    p.cyl(0.02, 0.02, 0.32, v.seat.x, seatY + 0.1, v.seat.z + 0.62, PAL.ink, 6, { rx: -1.1 });
  }
}

function bumpers(p: Piece, w: number, d: number, y: number, paint: string, h = 0.14): void {
  p.box(w - 0.08, h, 0.14, 0, y, d / 2 - 0.07, paint, 0.05);
  p.box(w - 0.08, h, 0.14, 0, y, -d / 2 + 0.07, paint, 0.05);
}

const carCompact: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.mint);
  car(
    p,
    {
      w: 1.72,
      d: 3.46,
      paint: c,
      wheelR: 0.3,
      body: [
        [1.7, 0.2],
        [1.73, 0.48],
        [1.62, 0.72],
        [0.9, 0.82],
        [0.55, 0.86],
        [-1.3, 0.92],
        [-1.68, 0.86],
        [-1.73, 0.6],
        [-1.7, 0.2],
      ],
      cabin: [
        [0.55, 0.86],
        [-0.05, 1.47],
        [-1.25, 1.47],
        [-1.45, 0.92],
      ],
      tuck: 0.08,
      wheelZ: [1.08, -1.12],
      rim: PAL.white,
    },
    'carCompact',
  );
  bumpers(p, 1.74, 3.5, 0.16, PAL.white, 0.16);
  // a cheery grille smile and a roof stripe
  p.box(0.62, 0.05, 0.03, 0, 0.42, 1.73, PAL.ink, 0.02);
  p.box(0.4, 0.012, 1.1, 0, 1.475, -0.62, PAL.white, 0.006);
  return p;
};

const carClassic: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch('#B8383B');
  car(
    p,
    {
      w: 1.96,
      d: 4.44,
      paint: c,
      wheelR: 0.33,
      body: [
        [2.18, 0.26],
        [2.22, 0.56],
        [2.1, 0.76],
        [0.4, 0.82],
        [-1.3, 0.84],
        [-1.9, 0.82],
        [-2.2, 0.76],
        [-2.22, 0.3],
        [-2.1, 0.22],
        [1.9, 0.22],
      ],
      cabin: [
        [0.15, 0.82],
        [-0.4, 1.36],
        [-1.15, 1.36],
        [-1.6, 0.84],
      ],
      tuck: 0.12,
      wheelZ: [1.42, -1.4],
      rim: PAL.chrome,
    },
    'carClassic',
  );
  bumpers(p, 2.0, 4.52, 0.22, PAL.chrome, 0.1);
  // whitewalls, a chrome grille with bars, a hood ornament line, chrome side spear, little fins
  for (const z of [1.42, -1.4])
    for (const s of [-1, 1])
      p.part(wheelName(z, s), () => p.rod(0.25, 0.25, s * 0.88, 0.33, z, PAL.white, 18));
  p.box(0.7, 0.26, 0.03, 0, 0.36, 2.21, PAL.chrome, 0.03);
  for (let k = 0; k < 7; k++) p.box(0.02, 0.22, 0.02, -0.3 + k * 0.1, 0.38, 2.225, PAL.ink);
  p.box(0.02, 0.02, 1.4, 0, 0.83, 1.3, PAL.chrome, 0.008);
  for (const s of [-1, 1]) {
    p.box(0.02, 0.03, 3.0, s * 0.935, 0.6, 0.0, PAL.chrome, 0.01);
    p.profile(
      [
        [-1.6, 0.8],
        [-2.2, 0.8],
        [-2.18, 0.95],
      ],
      0.06,
      s * 0.9,
      c,
      0.01,
    );
  }
  for (const [x, y] of [
    [-0.68, 0.66],
    [0.68, 0.66],
  ] as const)
    p.cyl(0.11, 0.11, 0.06, x, y, 2.17, PAL.chrome, 18, { rx: Math.PI / 2 });
  return p;
};

const carElectricSuv: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.sky);
  car(
    p,
    {
      w: 2.18,
      d: 4.7,
      paint: c,
      wheelR: 0.4,
      body: [
        [2.32, 0.3],
        [2.35, 0.7],
        [2.2, 0.98],
        [0.9, 1.08],
        [-1.9, 1.12],
        [-2.32, 1.08],
        [-2.36, 0.4],
        [-2.3, 0.28],
      ],
      cabin: [
        [0.9, 1.08],
        [0.1, 1.7],
        [-1.95, 1.7],
        [-2.2, 1.1],
      ],
      tuck: 0.1,
      wheelZ: [1.5, -1.5],
      rim: PAL.charcoal,
    },
    'carElectricSuv',
  );
  bumpers(p, 2.2, 4.74, 0.26, PAL.charcoal, 0.16);
  // the light bars front and back, roof rails, a black lower cladding
  p.box(1.5, 0.03, 0.03, 0, 0.9, 2.34, glow('#EAF6FF'), 0.012);
  p.box(1.6, 0.04, 0.03, 0, 1.0, -2.36, glow('#E8473F'), 0.012);
  for (const s of [-1, 1]) {
    p.box(0.04, 0.04, 1.7, s * 0.82, 1.72, -0.9, PAL.charcoal, 0.015);
    p.box(0.04, 0.16, 3.4, s * 1.05, 0.28, 0, PAL.charcoal, 0.02);
    for (const z of [0.2, -0.9]) p.box(0.02, 0.025, 0.18, s * 1.09, 0.98, z, PAL.charcoal, 0.008);
  }
  // built at 4.7 m and drawn a little shorter
  p.group.scale.z = 4.45 / 4.7;
  return p;
};

const carSports: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.red);
  car(
    p,
    {
      w: 1.96,
      d: 4.2,
      paint: c,
      wheelR: 0.33,
      body: [
        [2.08, 0.2],
        [2.1, 0.4],
        [1.95, 0.56],
        [0.4, 0.7],
        [-1.6, 0.74],
        [-2.06, 0.72],
        [-2.1, 0.4],
        [-2.05, 0.2],
      ],
      cabin: null,
      tuck: 0.1,
      wheelZ: [1.32, -1.3],
      rim: PAL.charcoal,
      seat: PAL.cream,
    },
    'carSports',
  );
  bumpers(p, 1.98, 4.24, 0.14, PAL.ink, 0.1);
  // open top: a raked windscreen in a frame, two roll hoops, the cockpit tub, side intakes, a
  // ducktail spoiler
  const v = VEHICLE_POINTS.carSports as VehiclePoints;
  p.pane(
    [
      [-0.78, 0.72, 0.28],
      [0.78, 0.72, 0.28],
      [0.72, 1.12, -0.05],
      [-0.72, 1.12, -0.05],
    ],
    TINT,
  );
  p.strut([-0.8, 0.7, 0.3], [-0.74, 1.14, -0.06], 0.04, 0.04, PAL.ink);
  p.strut([0.8, 0.7, 0.3], [0.74, 1.14, -0.06], 0.04, 0.04, PAL.ink);
  p.box(1.5, 0.03, 0.04, 0, 1.12, -0.06, PAL.ink, 0.01);
  for (const x of [v.seat.x, -v.seat.x]) {
    p.ring(0.2, 0.03, x, 0.9, -0.95, PAL.chrome, undefined, Math.PI);
  }
  p.box(0.9, 0.12, 0.3, 0, 0.62, 0.15, PAL.ink, 0.03);
  p.ring(0.16, 0.016, v.seat.x, v.seat.y + 0.32, v.seat.z + 0.42, PAL.ink, { rx: -0.6 });
  p.box(0.25, 0.05, 0.02, v.seat.x, 0.72, 0.03, glow('#7FD4FF', 'screen'), 0.01);
  for (const s of [-1, 1]) p.box(0.03, 0.14, 0.5, s * 0.945, 0.38, -0.55, PAL.ink, 0.02);
  p.box(1.7, 0.05, 0.3, 0, 0.75, -1.9, c, 0.02, { rx: 0.15 });
  return p;
};

const golfCart: ModelBuilder = () => {
  const p = new Piece();
  const body = PAL.white;
  // chassis, cowl, floor and the bench
  p.box(1.16, 0.2, 2.3, 0, 0.18, 0, PAL.charcoal, 0.03);
  p.profile(
    [
      [1.22, 0.3],
      [1.24, 0.62],
      [1.0, 0.82],
      [0.62, 0.86],
      [0.55, 0.38],
      [0.55, 0.3],
    ],
    1.14,
    0,
    body,
    0.04,
  );
  p.box(1.1, 0.16, 0.7, 0, 0.38, -0.2, body, 0.03);
  p.box(1.0, 0.12, 0.5, 0, 0.54, -0.15, PAL.teal, 0.04);
  p.box(1.0, 0.42, 0.1, 0, 0.62, -0.46, PAL.teal, 0.04, { rx: -0.12 });
  // the bag rack at the back with a golf bag
  p.box(1.0, 0.08, 0.5, 0, 0.4, -0.95, PAL.charcoal, 0.02);
  p.cyl(0.13, 0.13, 0.62, 0.2, 0.48, -0.98, PAL.navy, 14, { rx: -0.25 });
  for (let k = 0; k < 3; k++)
    p.cyl(0.02, 0.02, 0.18, 0.15 + k * 0.05, 1.05, -1.12, PAL.chrome, 6, { rx: -0.25 });
  // four posts and the striped canopy
  for (const [x, z] of [
    [-0.52, 0.55],
    [0.52, 0.55],
    [-0.52, -0.62],
    [0.52, -0.62],
  ] as const)
    p.cyl(0.022, 0.022, 1.3, x, 0.52, z, PAL.chrome, 8);
  p.box(1.24, 0.05, 1.5, 0, 1.8, -0.05, body, 0.02);
  for (let k = 0; k < 5; k++) p.box(0.12, 0.052, 1.5, -0.5 + k * 0.25, 1.8, -0.05, PAL.teal);
  // windscreen, steering column and wheel, small wheels, lights
  p.pane(
    [
      [-0.5, 0.9, 0.58],
      [0.5, 0.9, 0.58],
      [0.5, 1.76, 0.6],
      [-0.5, 1.76, 0.6],
    ],
    glow('#DDF1F8', 'screen'),
  );
  p.cyl(0.02, 0.02, 0.5, -0.25, 0.7, 0.42, PAL.ink, 6, { rx: -0.6 });
  p.ring(0.14, 0.016, -0.25, 1.06, 0.24, PAL.ink, { rx: -0.6 });
  for (const z of [0.82, -0.78])
    for (const s of [-1, 1])
      p.part(wheelName(z, s), () => p.wheel(0.21, 0.16, s * 0.53, 0.21, z, PAL.steel));
  const v = VEHICLE_POINTS.golfCart as VehiclePoints;
  for (const [x, y, z] of v.heads)
    p.cyl(0.06, 0.06, 0.04, x, y, z - 0.02, glow('#FFF6DA'), 14, { rx: Math.PI / 2 });
  for (const [x, y, z] of v.tails) p.box(0.12, 0.05, 0.03, x, y, z, glow('#E8473F'), 0.01);
  return p;
};

const bicycle: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.mint);
  const r = 0.33;
  const fz = 0.55;
  const rz = -0.55;
  // two spoked wheels
  const spoked = (z: number): void => {
    p.ring(r, 0.02, 0, r, z, PAL.rubber, { ry: Math.PI / 2 });
    p.ring(r - 0.025, 0.008, 0, r, z, PAL.chrome, { ry: Math.PI / 2 });
    const L = r - 0.03;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI;
      p.strut(
        [0, r + L * Math.cos(a), z + L * Math.sin(a)],
        [0, r - L * Math.cos(a), z - L * Math.sin(a)],
        0.005,
        0.005,
        PAL.steel,
      );
    }
    p.rod(0.02, 0.06, 0, r, z, PAL.chrome, 8);
  };
  p.part('fork', () => p.part(wheelName(fz, 0), () => spoked(fz)));
  p.part(wheelName(rz, 0), () => spoked(rz));
  // the step-through frame: down tube, seat tube, chain stays, fork
  const bb: [number, number, number] = [0, 0.3, -0.08];
  const head: [number, number, number] = [0, 0.82, 0.38];
  const seatTop: [number, number, number] = [0, 0.78, -0.22];
  p.tube([head, [0, 0.55, 0.24], bb], 0.022, c, false, 12);
  p.tube([bb, seatTop], 0.022, c, false, 4);
  p.tube([bb, [0, r, rz]], 0.014, c, false, 4);
  p.tube([seatTop, [0, r, rz]], 0.012, c, false, 4);
  const mudguard = (z: number): Mesh =>
    p.ring(r + 0.03, 0.02, 0, r, z, c, { ry: Math.PI / 2, rx: 0 }, Math.PI * 0.55);
  // saddle, chain ring, rear mudguard
  p.box(0.12, 0.05, 0.24, 0, 0.82, -0.26, PAL.walnut, 0.025);
  p.ring(0.09, 0.012, 0, 0.3, -0.08, PAL.steel, { ry: Math.PI / 2 });
  mudguard(rz);
  // what turns with the bars: the fork, the bars, the basket, the front mudguard, a bell, the lamp
  p.part('fork', () => {
    p.tube([head, [0, r, fz]], 0.016, c, false, 4);
    p.cyl(0.012, 0.012, 0.14, 0, 0.82, 0.38, PAL.chrome, 6);
    p.tube(
      [
        [-0.24, 0.98, 0.3],
        [-0.12, 0.96, 0.38],
        [0.12, 0.96, 0.38],
        [0.24, 0.98, 0.3],
      ],
      0.012,
      PAL.chrome,
      false,
      12,
    );
    for (const s of [-1, 1]) p.rod(0.018, 0.08, s * 0.25, 0.98, 0.29, PAL.walnut, 8);
    p.box(0.32, 0.2, 0.24, 0, 0.74, 0.6, PAL.oak, 0.02);
    p.box(0.28, 0.02, 0.2, 0, 0.93, 0.6, PAL.butter);
    mudguard(fz);
    p.ball(0.022, 0.18, 0.99, 0.36, PAL.brass, [1, 0.6, 1], 8);
    p.cyl(0.035, 0.035, 0.05, 0, 0.8, 0.76, glow('#FFF6DA'), 12, { rx: Math.PI / 2 });
  });
  // a kickstand
  p.cyl(0.01, 0.01, 0.32, 0.05, 0.0, -0.1, PAL.steel, 4, { rz: -0.35 });
  return p;
};

const moped: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.mint);
  p.part('fork', () =>
    p.part(wheelName(0.55, 0), () => p.wheel(0.2, 0.1, 0, 0.2, 0.55, PAL.cream)),
  );
  p.part(wheelName(-0.55, 0), () => p.wheel(0.2, 0.1, 0, 0.2, -0.55, PAL.cream));
  // the curvy rear shell, the floorboard, the leg shield and the seat
  p.profile(
    [
      [-0.78, 0.36],
      [-0.4, 0.3],
      [-0.1, 0.32],
      [-0.08, 0.62],
      [-0.3, 0.66],
      [-0.76, 0.7],
      [-0.82, 0.55],
    ],
    0.46,
    0,
    c,
    0.06,
  );
  p.box(0.34, 0.06, 0.6, 0, 0.26, 0.05, PAL.charcoal, 0.02);
  p.profile(
    [
      [0.32, 0.26],
      [0.46, 0.3],
      [0.52, 1.0],
      [0.42, 1.04],
      [0.3, 0.32],
    ],
    0.44,
    0,
    c,
    0.05,
  );
  p.box(0.32, 0.1, 0.56, 0, 0.66, -0.36, PAL.walnut, 0.05);
  // what turns with the bars: the mudguard, the column, the bars and the round headlamp
  p.part('fork', () => {
    p.shell(0.24, 0, 0.24, 0.55, c, 0, Math.PI * 2, 0, Math.PI * 0.42, [0.5, 0.8, 1]);
    p.cyl(0.03, 0.03, 0.52, 0, 0.56, 0.5, PAL.chrome, 8, { rx: -0.2 });
    p.rod(0.016, 0.62, 0, 1.06, 0.4, PAL.chrome, 8);
    for (const s of [-1, 1]) p.rod(0.02, 0.1, s * 0.3, 1.06, 0.4, PAL.ink, 8);
    p.cyl(0.1, 0.1, 0.1, 0, 1.0, 0.48, c, 18, { rx: Math.PI / 2 });
    p.cyl(0.08, 0.08, 0.02, 0, 1.0, 0.54, glow('#FFF6DA'), 18, { rx: Math.PI / 2 });
  });
  p.box(0.12, 0.05, 0.03, 0, 0.7, -0.86, glow('#E8473F'), 0.01);
  p.cyl(0.03, 0.035, 0.3, 0.2, 0.22, -0.6, PAL.chrome, 8, { rx: Math.PI / 2 });
  p.box(0.3, 0.2, 0.22, 0, 0.72, -0.68, shade(c, 0.85), 0.03);
  return p;
};

export const VEHICLE_MODELS: Record<string, ModelBuilder> = {
  carCompact,
  carClassic,
  carElectricSuv,
  carSports,
  golfCart,
  bicycle,
  moped,
};
