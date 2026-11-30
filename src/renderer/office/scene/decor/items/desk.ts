import { Group } from 'three';
import {
  PAL,
  ball,
  box,
  cone,
  cyl,
  darken,
  ellipsoid,
  glow,
  lathe,
  lighten,
  moving,
  part,
  ring,
  soft,
  tube,
  type ProcBuilder,
} from './kit';
import { calm, glassMaterial, rod } from './techParts';

const INK = '#3A2E28';

const MUG_LOOKS: Readonly<Record<string, { body: string; band: string }>> = {
  honey: { body: '#E3B15C', band: '#F6E2B4' },
  sage: { body: '#9DB892', band: '#E6EFDC' },
  navy: { body: '#3F5578', band: '#D9E2F0' },
  rose: { body: '#E0A0A8', band: '#F8E3E3' },
  cream: { body: '#EFE4CF', band: '#C97B55' },
};

// A mug of coffee with a handle and a little steam that curls up and fades (still when motion is
// off).
const coffeeMug: ProcBuilder = (ctx) => {
  const g = part('coffeeMug');
  const look =
    MUG_LOOKS[ctx.look ?? 'honey'] ?? (MUG_LOOKS.honey as { body: string; band: string });
  const cx = -0.012;
  lathe(
    g,
    [
      [0.001, 0],
      [0.034, 0],
      [0.039, 0.008],
      [0.041, 0.084],
      [0.037, 0.09],
      [0.001, 0.09],
    ],
    look.body,
    cx,
    0,
    0,
    20,
  );
  cyl(g, 0.0415, 0.0415, 0.018, look.band, cx, 0.052, 0, 20);
  cyl(g, 0.034, 0.034, 0.003, '#4A2F22', cx, 0.0875, 0, 18);
  const handle = ring(g, 0.02, 0.0055, look.body, 0.034, 0.05, 0, 0, 0);
  handle.scale.set(0.9, 1.15, 1);
  const wisp = glassMaterial('#FFFFFF', 0.4);
  const puffs = [0, 1, 2].map((i) => {
    const s = moving(
      ball(g, [0.009, 0.0105, 0.008][i] as number, wisp, cx, 0.097 + i * 0.0105, 0, 8),
    );
    return s;
  });
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      puffs.forEach((p, i) => {
        p.position.x = cx + Math.sin(t * 0.9 + i * 1.7) * 0.006 * k * (i + 1);
        p.position.y = 0.097 + i * 0.0105 + Math.sin(t * 0.7 + i) * 0.002 * k;
        p.scale.setScalar(1 + Math.sin(t * 1.3 + i * 2.1) * 0.12 * k);
      });
    },
  };
};

const CUP_LOOKS: Readonly<Record<string, string>> = {
  terracotta: '#C97B55',
  ink: '#4A5164',
  sage: '#8FAE8B',
};
const PENCILS = ['#E4572E', '#F0C040', '#3FA7D6', '#7CC9A2', '#F5F0E6', '#C86AA8'];

/** A round cup with pencils and a ruler leaning out of it */
const penCup: ProcBuilder = (ctx) => {
  const g = part('penCup');
  const colour = CUP_LOOKS[ctx.look ?? 'terracotta'] ?? '#C97B55';
  lathe(
    g,
    [
      [0.001, 0],
      [0.036, 0],
      [0.04, 0.006],
      [0.042, 0.088],
      [0.038, 0.094],
      [0.001, 0.094],
    ],
    colour,
    0,
    0,
    0,
    18,
  );
  cyl(g, 0.0425, 0.0425, 0.012, darken(colour, 0.18), 0, 0.03, 0, 18);
  const spread: [number, number][] = [
    [-0.018, 0.006],
    [0.012, -0.014],
    [0.02, 0.012],
    [-0.006, 0.02],
    [-0.016, -0.014],
    [0.002, -0.004],
  ];
  spread.forEach(([dx, dz], i) => {
    const top = 0.155 + (i % 3) * 0.01;
    rod(g, [dx * 0.2, 0.06, dz * 0.2], [dx, top, dz], 0.0045, 0.0042, PENCILS[i] as string, 6);
    rod(g, [dx, top, dz], [dx * 1.02, top + 0.009, dz * 1.02], 0.0042, 0.0016, '#E8C79A', 6);
  });
  // a short ruler, leaning against the rim
  const ruler = box(g, 0.012, 0.11, 0.003, '#E9DDC2', 0.024, 0.1, -0.012);
  ruler.rotation.z = -0.22;
  return { group: g };
};

const NOTE_LOOKS: Readonly<Record<string, [string, string]>> = {
  yellow: ['#F5DD7E', '#F9EBA6'],
  pink: ['#F2A9B7', '#F8CBD3'],
  mint: ['#A9D8B7', '#C9E8D2'],
};

const stickyNotes: ProcBuilder = (ctx) => {
  const g = part('stickyNotes');
  const [pad, top] = NOTE_LOOKS[ctx.look ?? 'yellow'] ?? (NOTE_LOOKS.yellow as [string, string]);
  box(g, 0.075, 0.026, 0.075, pad, -0.03, 0.013, 0);
  box(g, 0.077, 0.002, 0.077, darken(pad, 0.12), -0.03, 0.001, 0);
  const lift = box(g, 0.075, 0.0025, 0.075, top, -0.03, 0.0275, 0.003);
  lift.rotation.y = 0.1;
  const loose = box(g, 0.07, 0.002, 0.07, top, 0.036, 0.001, 0.004);
  loose.rotation.y = -0.2;
  for (let i = 0; i < 3; i++) {
    const line = box(
      g,
      0.044 - i * 0.008,
      0.0012,
      0.0032,
      '#8A7458',
      0.036,
      0.0026,
      -0.014 + i * 0.012,
    );
    line.rotation.y = -0.2;
  }
  return { group: g };
};

const MAT_LOOKS: Readonly<Record<string, string>> = {
  ink: '#3F4656',
  sage: '#8EA88B',
  clay: '#C98660',
  cream: '#E9DCC4',
};

const deskMat: ProcBuilder = (ctx) => {
  const g = part('deskMat');
  const c = MAT_LOOKS[ctx.look ?? 'ink'] ?? '#3F4656';
  soft(g, 0.46, 0.01, 0.25, 0.004, darken(c, 0.12), 0, 0.005, 0);
  soft(g, 0.44, 0.005, 0.23, 0.003, c, 0, 0.0115, 0);
  // the stitches: a row of pale dashes along the front and back
  for (let i = 0; i < 11; i++) {
    const x = -0.2 + i * 0.04;
    box(g, 0.02, 0.0012, 0.0024, lighten(c, 0.5), x, 0.0145, 0.1);
    box(g, 0.02, 0.0012, 0.0024, lighten(c, 0.5), x, 0.0145, -0.1);
  }
  return { group: g };
};

const CUBE = ['#E4572E', '#F2F2EA', '#3FA7D6', '#F0C040', '#5DAA6F', '#F08A3C'];

const puzzleCube: ProcBuilder = () => {
  const g = part('puzzleCube');
  const turned = new Group();
  turned.rotation.y = 0.55;
  turned.position.y = 0.0275;
  g.add(turned);
  const S = 0.055;
  const h = S / 2;
  box(turned, S, S, S, '#2E2A28', 0, 0, 0);
  // 3 x 3 stickers on each of the six faces, the colours dealt out with a fixed hand so it reads as
  // scrambled
  const faces: [
    number,
    [number, number, number],
    (a: number, b: number) => [number, number, number],
  ][] = [
    [0, [0, 0, 1], (a, b) => [a, b, h]],
    [1, [0, 0, -1], (a, b) => [a, b, -h]],
    [2, [1, 0, 0], (a, b) => [h, a, b]],
    [3, [-1, 0, 0], (a, b) => [-h, a, b]],
    [4, [0, 1, 0], (a, b) => [a, h, b]],
    [5, [0, -1, 0], (a, b) => [a, -h, b]],
  ];
  const step = S / 3;
  faces.forEach(([f, n, at]) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const colour = CUBE[(f + (i + 1) * 2 + (j + 1) * 3 + (f % 2)) % 6] as string;
        const [x, y, z] = at(i * step, j * step);
        const sx = n[0] !== 0 ? 0.0015 : step * 0.86;
        const sy = n[1] !== 0 ? 0.0015 : step * 0.86;
        const sz = n[2] !== 0 ? 0.0015 : step * 0.86;
        box(turned, sx, sy, sz, colour, x, y, z);
      }
  });
  return { group: g };
};

const SCREENS: Readonly<Record<string, { lines: string[]; ground: string }>> = {
  code: { ground: '#222A38', lines: ['#7FD0A8', '#F0C77A', '#8FB4F0', '#E58AA0'] },
  chart: { ground: '#20303A', lines: ['#7FD0E8', '#F0C77A', '#A8E0A0', '#F2A0A0'] },
  night: { ground: '#1C2236', lines: ['#F6E9B2', '#C8D2F8', '#F6E9B2', '#C8D2F8'] },
};

const secondScreen: ProcBuilder = (ctx) => {
  const g = part('secondScreen');
  const look = SCREENS[ctx.look ?? 'code'] ?? (SCREENS.code as { lines: string[]; ground: string });
  soft(g, 0.13, 0.01, 0.1, 0.004, '#4E5058', 0, 0.005, 0.0);
  cyl(g, 0.012, 0.014, 0.12, '#62656E', 0, 0.07, -0.015, 10);
  soft(g, 0.3, 0.19, 0.022, 0.006, '#34363C', 0, 0.185, -0.02);
  box(g, 0.28, 0.17, 0.003, look.ground, 0, 0.185, -0.008);
  const lit = look.lines;
  if (ctx.look === 'chart') {
    const bars = [0.05, 0.085, 0.065, 0.11, 0.14, 0.1];
    bars.forEach((h, i) =>
      box(
        g,
        0.026,
        h,
        0.002,
        glow(lit[i % lit.length] as string),
        -0.11 + i * 0.04,
        0.12 + h / 2,
        -0.0055,
      ),
    );
  } else if (ctx.look === 'night') {
    ball(g, 0.026, glow(lit[0] as string), 0.07, 0.225, -0.0055, 12).scale.z = 0.12;
    [
      [-0.09, 0.24],
      [-0.04, 0.215],
      [-0.07, 0.17],
      [0.02, 0.255],
      [0.1, 0.165],
      [-0.11, 0.2],
    ].forEach(([x, y], i) =>
      box(
        g,
        0.006,
        0.006,
        0.002,
        glow(lit[(i + 1) % lit.length] as string),
        x as number,
        y as number,
        -0.0055,
      ),
    );
  } else {
    const rows: [number, number][] = [
      [0.07, 0],
      [0.11, 0.02],
      [0.08, 0.02],
      [0.14, 0.04],
      [0.05, 0.04],
      [0.1, 0.02],
      [0.06, 0],
    ];
    rows.forEach(([w, indent], i) =>
      box(
        g,
        w,
        0.008,
        0.002,
        glow(lit[i % lit.length] as string),
        -0.125 + indent + w / 2,
        0.248 - i * 0.0185,
        -0.0055,
      ),
    );
  }
  const cursor = moving(box(g, 0.006, 0.011, 0.002, glow('#FFF4D6'), -0.06, 0.12, -0.0055));
  return {
    group: g,
    animate: (t, motion) => {
      cursor.visible = motion === 'still' || Math.floor(t * 1.4) % 2 === 0;
    },
  };
};

const CATS: Readonly<Record<string, { body: string; trim: string }>> = {
  cream: { body: '#F5ECD9', trim: '#C8473F' },
  black: { body: '#3C3A44', trim: '#D9B24E' },
  gold: { body: '#E3BC5E', trim: '#C8473F' },
};

// A good-luck cat on a small plinth, one paw raised that beckons slowly.
const luckyCat: ProcBuilder = (ctx) => {
  const g = part('luckyCat');
  const look = CATS[ctx.look ?? 'cream'] ?? (CATS.cream as { body: string; trim: string });
  const shade = darken(look.body, 0.1);
  soft(g, 0.09, 0.016, 0.07, 0.006, look.trim, 0, 0.008, 0);
  ellipsoid(g, 0.036, 0.04, 0.03, look.body, 0, 0.04, 0, 14);
  ellipsoid(g, 0.034, 0.03, 0.028, look.body, 0, 0.088, 0.002, 14);
  for (const s of [-1, 1]) {
    cone(g, 0.011, 0.024, look.body, s * 0.022, 0.12, 0, 4).rotation.z = -s * 0.25;
    cone(g, 0.0062, 0.016, look.trim, s * 0.022, 0.119, 0.004, 4).rotation.z = -s * 0.25;
    ball(g, 0.0034, INK, s * 0.012, 0.092, 0.027, 8);
    ellipsoid(g, 0.0055, 0.0085, 0.006, shade, s * 0.016, 0.02, 0.026, 8);
  }
  ellipsoid(g, 0.005, 0.0036, 0.003, '#E58A8F', 0, 0.082, 0.028, 8);
  tube(
    g,
    [
      [-0.008, 0.078, 0.027],
      [0, 0.0755, 0.029],
      [0.008, 0.078, 0.027],
    ],
    0.0012,
    INK,
    8,
  );
  // the collar with its gold bell
  cyl(g, 0.031, 0.034, 0.008, look.trim, 0, 0.068, 0.002, 14);
  ball(g, 0.0075, PAL.brass, 0, 0.062, 0.03, 8);
  // the waving arm, hinged at the shoulder, a pad on its paw
  const arm = moving(new Group());
  arm.position.set(0.03, 0.058, 0.014);
  g.add(arm);
  ellipsoid(arm, 0.0105, 0.026, 0.012, look.body, 0.004, 0.022, 0, 10);
  ball(arm, 0.0125, look.body, 0.008, 0.048, 0, 10);
  ball(arm, 0.0045, '#E58A8F', 0.008, 0.048, 0.01, 6);
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      arm.rotation.z = -0.18 + Math.sin(t * 2.4) * 0.34 * k;
    },
  };
};

const SUITS: Readonly<Record<string, { suit: string; trim: string }>> = {
  white: { suit: '#F2EEE6', trim: '#D9663F' },
  sunset: { suit: '#E69A63', trim: '#F6E6C8' },
};

const astronaut: ProcBuilder = (ctx) => {
  const g = part('astronaut');
  const look = SUITS[ctx.look ?? 'white'] ?? (SUITS.white as { suit: string; trim: string });
  cyl(g, 0.04, 0.045, 0.014, '#8E8A88', 0, 0.007, 0, 16);
  for (const s of [-1, 1]) {
    cyl(g, 0.011, 0.012, 0.05, look.suit, s * 0.014, 0.039, 0, 10);
    ellipsoid(g, 0.014, 0.008, 0.019, look.trim, s * 0.014, 0.021, 0.004, 8);
  }
  soft(g, 0.06, 0.06, 0.04, 0.014, look.suit, 0, 0.09, 0);
  box(g, 0.042, 0.062, 0.022, darken(look.suit, 0.1), 0, 0.094, -0.03);
  ball(g, 0.036, look.suit, 0, 0.14, 0, 16);
  ellipsoid(g, 0.027, 0.022, 0.013, '#C9A24E', 0, 0.141, 0.03, 12);
  ellipsoid(g, 0.012, 0.007, 0.004, '#F6E9C0', -0.008, 0.149, 0.039, 8);
  box(g, 0.02, 0.012, 0.004, look.trim, 0, 0.098, 0.021);
  for (const s of [-1, 1]) {
    const arm = ellipsoid(g, 0.009, 0.026, 0.01, look.suit, s * 0.039, 0.093, 0, 8);
    arm.rotation.z = s === 1 ? -0.9 : 0.2;
    if (s === 1) arm.position.set(0.05, 0.116, 0);
    ball(g, 0.0105, '#D8D2C6', s === 1 ? 0.063 : -0.043, s === 1 ? 0.135 : 0.068, 0, 8);
  }
  return { group: g };
};

const TROPHIES: Readonly<Record<string, string>> = {
  gold: '#D9B14E',
  silver: '#C4C8CE',
  bronze: '#B8794A',
};

/** A cup on a stepped wooden base with a star on the front. For the day an agent ships it. */
const trophyCup: ProcBuilder = (ctx) => {
  const g = part('trophyCup');
  const c = TROPHIES[ctx.look ?? 'gold'] ?? '#D9B14E';
  soft(g, 0.07, 0.016, 0.05, 0.004, '#6A4630', 0, 0.008, 0);
  soft(g, 0.054, 0.014, 0.04, 0.004, '#7C553A', 0, 0.023, 0);
  cyl(g, 0.012, 0.016, 0.014, c, 0, 0.037, 0, 12);
  cyl(g, 0.006, 0.006, 0.034, c, 0, 0.061, 0, 8);
  lathe(
    g,
    [
      [0.001, 0],
      [0.012, 0.004],
      [0.036, 0.05],
      [0.04, 0.066],
      [0.034, 0.066],
      [0.001, 0.014],
    ],
    c,
    0,
    0.074,
    0,
    18,
  );
  for (const s of [-1, 1])
    tube(
      g,
      [
        [s * 0.036, 0.136, 0],
        [s * 0.056, 0.126, 0],
        [s * 0.054, 0.1, 0],
        [s * 0.032, 0.093, 0],
      ],
      0.0042,
      c,
      14,
    );
  cone(g, 0.011, 0.014, lighten(c, 0.35), 0, 0.044, 0.0205, 5).rotation.x = Math.PI / 2;
  return { group: g };
};

const miniArcade: ProcBuilder = () => {
  const g = part('miniArcade');
  const body = '#5A4B8A';
  const dark = darken(body, 0.25);
  soft(g, 0.14, 0.2, 0.1, 0.008, body, 0, 0.1, -0.005);
  soft(g, 0.145, 0.02, 0.11, 0.006, dark, 0, 0.01, -0.005);
  // the control deck juts forward with a stick and two buttons
  const deck = soft(g, 0.14, 0.016, 0.06, 0.005, dark, 0, 0.105, 0.05);
  deck.rotation.x = -0.18;
  cyl(g, 0.0035, 0.0035, 0.024, '#CFCFD6', -0.035, 0.121, 0.048, 8);
  ball(g, 0.0085, '#E4572E', -0.035, 0.137, 0.048, 10);
  ball(g, 0.0065, '#F0C040', 0.02, 0.115, 0.05, 8);
  ball(g, 0.0065, '#3FA7D6', 0.04, 0.113, 0.054, 8);
  // the screen, recessed, and the marquee above it
  box(g, 0.1, 0.07, 0.004, '#171A24', 0, 0.152, 0.046);
  const screen = moving(box(g, 0.09, 0.06, 0.003, glow('#7FD0FF'), 0, 0.152, 0.049));
  box(g, 0.12, 0.026, 0.01, '#2E2C40', 0, 0.2, 0.04);
  box(g, 0.1, 0.014, 0.004, glow('#F2B25D'), 0, 0.2, 0.0475);
  // a pixel creature on the screen: a few dark squares
  for (const [x, y] of [
    [-0.012, 0.16],
    [0.012, 0.16],
    [0, 0.152],
    [-0.018, 0.144],
    [0.018, 0.144],
  ] as const)
    box(g, 0.01, 0.01, 0.002, '#27304A', x, y, 0.0515);
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      screen.scale.set(1, 1 - 0.04 * k * (0.5 + 0.5 * Math.sin(t * 7.1)), 1);
    },
  };
};

export const DESK_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  coffeeMug,
  penCup,
  stickyNotes,
  deskMat,
  puzzleCube,
  secondScreen,
  luckyCat,
  astronaut,
  trophyCup,
  miniArcade,
};
