import { Mesh, type BufferGeometry } from 'three';
import { wallReservations, type WallBox } from '../decorSlots';
import type { OfficeLayout } from '../deskLayout';
import { toonMaterial } from '../style/toon';
import { CASING_WIDTH, wallOpenings } from '../wallTrim';
import { mergeParts, type Part } from './deskClutter';

export type FixtureKind = 'switch' | 'thermostat' | 'outlet' | 'outletData';

export interface WallFixture {
  kind: FixtureKind;
  wall: 'z0' | 'x0';
  along: number;
  y: number;
}

/** The plate's (or body's) width and height, and how far it stands off the wall */
export const FIXTURE_SIZE: Readonly<Record<FixtureKind, { w: number; h: number; d: number }>> = {
  switch: { w: 0.072, h: 0.116, d: 0.008 },
  thermostat: { w: 0.088, h: 0.112, d: 0.022 },
  outlet: { w: 0.072, h: 0.116, d: 0.008 },
  outletData: { w: 0.13, h: 0.116, d: 0.008 },
};

export const OUTLET_Y = 1.07;
export const SWITCH_Y = 1.18;
export const THERMOSTAT_Y = 1.5;
const OUTLET_STEP = 2.6;
const MIN_GAP = 1.6;
const SLIDE = 0.9;
const MARGIN = 0.06;

const overlaps = (b: WallBox, from: number, to: number, y0: number, y1: number): boolean =>
  Math.min(b.to, to) > Math.max(b.from, from) && Math.min(b.y1, y1) > Math.max(b.y0, y0);

// Is a fixture of this kind clear here (inside the wall, out of every opening and every box in
// `boxes`)?
function clear(
  kind: FixtureKind,
  along: number,
  y: number,
  length: number,
  openings: readonly { from: number; to: number }[],
  boxes: readonly WallBox[],
): boolean {
  const { w, h } = FIXTURE_SIZE[kind];
  const from = along - w / 2 - MARGIN;
  const to = along + w / 2 + MARGIN;
  if (from < 0.15 || to > length - 0.15) return false;
  if (openings.some((o) => to > o.from - CASING_WIDTH && from < o.to + CASING_WIDTH)) return false;
  return !boxes.some((b) => overlaps(b, from, to, y - h / 2 - MARGIN, y + h / 2 + MARGIN));
}

export function planWallFixtures(layout: OfficeLayout): WallFixture[] {
  const res = wallReservations(layout);
  const out: WallFixture[] = [];
  const door = layout.door;
  const half = door.w / 2;

  // the switch beside the front door, on the right of it if it is clear (else the left).
  const zOpen = wallOpenings(layout, 'z0');
  const nearDoor = switchBoxes(layout, res.z0);
  for (const side of [1, -1]) {
    const along = door.x + side * (half + CASING_WIDTH + 0.11);
    if (clear('switch', along, SWITCH_Y, layout.width, zOpen, nearDoor)) {
      out.push({ kind: 'switch', wall: 'z0', along, y: SWITCH_Y });
      break;
    }
  }
  // the thermostat: at eye height on the same wall, the clear spot nearest the door
  thermostat: for (let k = 0; k <= 240; k++) {
    for (const side of [1, -1]) {
      const along =
        Math.round((door.x + side * (half + CASING_WIDTH + 0.3 + k * 0.05)) * 1000) / 1000;
      if (clear('thermostat', along, THERMOSTAT_Y, layout.width, zOpen, res.z0)) {
        out.push({ kind: 'thermostat', wall: 'z0', along, y: THERMOSTAT_Y });
        break thermostat;
      }
    }
  }

  let n = 0;
  for (const wall of ['z0', 'x0'] as const) {
    const length = wall === 'z0' ? layout.width : layout.depth;
    const openings = wallOpenings(layout, wall);
    const boxes = [...res[wall], ...out.filter((f) => f.wall === wall).map((f) => fixtureBox(f))];
    let last = -Infinity;
    for (let aim = 0.9; aim < length - 0.3; aim += OUTLET_STEP) {
      // every third one is a double with a network jack (the desks' cables need somewhere to go)
      const kind: FixtureKind = n % 3 === 1 ? 'outletData' : 'outlet';
      let best: number | null = null;
      for (let k = 0; k <= SLIDE / 0.05; k++) {
        for (const sign of k === 0 ? [1] : [1, -1]) {
          const along = Math.round((aim + sign * k * 0.05) * 1000) / 1000;
          if (along - last < MIN_GAP) continue;
          if (clear(kind, along, OUTLET_Y, length, openings, boxes)) {
            best = along;
            break;
          }
        }
        if (best !== null) break;
      }
      if (best === null) continue;
      out.push({ kind, wall, along: best, y: OUTLET_Y });
      last = best;
      n++;
    }
  }
  return out;
}

// A picture's frame (room.ts buildArt: 0.3 x 0.38 m of picture in a frame 0.05 m larger).
export const ART_FRAME = { w: 0.35, h: 0.43 };

export function switchBoxes(layout: OfficeLayout, z0: readonly WallBox[]): WallBox[] {
  const door = layout.door;
  const art = layout.furniture.filter(
    (f) => f.kind === 'wallArt' && f.position.z < 0.5 && f.position.x >= 0.2,
  );
  const isArt = (b: WallBox): boolean =>
    art.some(
      (f) =>
        Math.abs((b.from + b.to) / 2 - f.position.x) < 1e-6 &&
        Math.abs((b.y0 + b.y1) / 2 - (f.y ?? 1.5)) < 1e-6,
    );
  const isDoor = (b: WallBox): boolean =>
    b.from <= door.x - door.w / 2 && b.to >= door.x + door.w / 2 && b.y0 <= 0;
  return [
    ...z0.filter((b) => !isDoor(b) && !isArt(b)),
    ...art.map((f) => ({
      from: f.position.x - ART_FRAME.w / 2,
      to: f.position.x + ART_FRAME.w / 2,
      y0: (f.y ?? 1.5) - ART_FRAME.h / 2,
      y1: (f.y ?? 1.5) + ART_FRAME.h / 2,
    })),
  ];
}

// The stretch of wall a fixture covers (along, height), as a reservation box.
export function fixtureBox(f: WallFixture): WallBox {
  const { w, h } = FIXTURE_SIZE[f.kind];
  return { from: f.along - w / 2, to: f.along + w / 2, y0: f.y - h / 2, y1: f.y + h / 2 };
}

export const FIXTURE_COLOURS = {
  plate: '#F2EEE6',
  face: '#E3DDD2',
  slot: '#57504A',
  rocker: '#FAF8F3',
  body: '#EFEAE1',
  display: '#3D4A4E',
  readout: '#9FD3C0',
  jack: '#6E7479',
} as const;

export function fixtureParts(kind: FixtureKind): Part[] {
  const C = FIXTURE_COLOURS;
  const { w, h, d } = FIXTURE_SIZE[kind];
  const parts: Part[] = [
    {
      shape: 'box',
      dims: [w, h, d],
      at: [0, 0, d / 2],
      colour: kind === 'thermostat' ? C.body : C.plate,
    },
  ];
  const proud = (
    dw: number,
    dh: number,
    dd: number,
    x: number,
    y: number,
    colour: string,
    z0 = d,
  ): Part => ({
    shape: 'box',
    dims: [dw, dh, dd],
    at: [x, y, z0 + dd / 2],
    colour,
  });
  // A receptacle: its face and two slots (and the earth below them).
  const socket = (x: number, y: number): void => {
    parts.push(proud(0.04, 0.034, 0.003, x, y, C.face));
    for (const sx of [-0.008, 0.008])
      parts.push(proud(0.0035, 0.011, 0.0012, x + sx, y + 0.004, C.slot, d + 0.003));
    parts.push(proud(0.005, 0.005, 0.0012, x, y - 0.009, C.slot, d + 0.003));
  };
  switch (kind) {
    case 'outlet':
      socket(0, 0.026);
      socket(0, -0.026);
      break;
    case 'outletData':
      socket(-0.03, 0.026);
      socket(-0.03, -0.026);
      parts.push(proud(0.022, 0.02, 0.003, 0.03, 0.018, C.face));
      parts.push(proud(0.013, 0.011, 0.0012, 0.03, 0.017, C.jack, d + 0.003));
      parts.push(proud(0.022, 0.02, 0.003, 0.03, -0.018, C.face));
      parts.push(proud(0.013, 0.011, 0.0012, 0.03, -0.019, C.jack, d + 0.003));
      break;
    case 'switch':
      // the rocker, pressed down at the top (the lights are on)
      parts.push({
        shape: 'box',
        dims: [0.028, 0.058, 0.008],
        at: [0, 0, d + 0.004],
        rot: [0.09, 0, 0],
        colour: C.rocker,
      });
      break;
    case 'thermostat':
      // a softer front, the little screen with its reading and two buttons under it
      parts.push(proud(w - 0.012, h - 0.012, 0.003, 0, 0, C.plate));
      parts.push(proud(0.054, 0.032, 0.0015, 0, 0.018, C.display, d + 0.003));
      parts.push(proud(0.022, 0.012, 0.0008, -0.006, 0.019, C.readout, d + 0.0045));
      for (const bx of [-0.014, 0.014])
        parts.push(proud(0.016, 0.009, 0.0025, bx, -0.026, C.face, d + 0.003));
      break;
  }
  return parts;
}

export function wallFixturesGeometry(fixtures: readonly WallFixture[]): BufferGeometry {
  const parts: Part[] = [];
  for (const f of fixtures) {
    for (const p of fixtureParts(f.kind)) {
      const [u, v, n] = p.at;
      const rot = p.rot ?? [0, 0, 0];
      if (f.wall === 'z0') {
        parts.push({ ...p, at: [f.along + u, f.y + v, n], rot });
      } else {
        // on the x = 0 wall the plate faces +x
        parts.push({
          ...p,
          at: [n, f.y + v, f.along - u],
          rot: [rot[0], rot[1] + Math.PI / 2, rot[2]],
        });
      }
    }
  }
  return mergeParts(parts, false);
}

export function buildWallFixtures(layout: OfficeLayout): Mesh | null {
  const plan = planWallFixtures(layout);
  if (!plan.length) return null;
  const mesh = new Mesh(
    wallFixturesGeometry(plan),
    toonMaterial('#FFFFFF', { vertexColors: true }),
  );
  mesh.name = 'wallFixtures';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  // (vertex colours: the static merge would drop them)
  mesh.userData.keep = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}
