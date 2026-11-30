import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Shape,
  SphereGeometry,
  Vector3,
} from 'three';
import { bar, merged, mesh, rotorDisc, type Factory } from './procKit';

const INK = '#5A4636';
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

function flat(points: readonly [number, number][], depth: number, color: string): Mesh {
  const shape = new Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geometry.translate(0, 0, -depth / 2);
  return mesh(geometry, color);
}

// A flat shape lying on the ground plane: points are (x, z), the extrusion goes up by `depth`.
function slab(points: readonly [number, number][], depth: number, color: string): Mesh {
  // the shape's y becomes -z when the extrusion (+z) is turned up (+y)
  const m = flat(
    points.map(([x, z]) => [x, -z] as [number, number]),
    depth,
    color,
  );
  m.geometry.translate(0, 0, depth / 2);
  m.geometry.rotateX(-Math.PI / 2);
  return m;
}

function helicopter(): ReturnType<Factory> {
  const root = new Group();
  const body = mesh(new SphereGeometry(0.5, 14, 10), '#F28B82');
  body.scale.set(0.78, 0.72, 1.1);
  body.position.y = 0.78;
  // a cream band round the body (a flattened ring)
  const stripe = mesh(new CylinderGeometry(0.4, 0.4, 0.08, 14), '#FFFDF6');
  stripe.rotation.x = Math.PI / 2;
  // (local x is the width, local y the length of the band along the body, local z the height)
  stripe.scale.set(1.0, 1.2, 0.93);
  stripe.position.set(0, 0.78, -0.03);
  const glass = mesh(new SphereGeometry(0.34, 12, 8), '#CFE9F7');
  glass.scale.set(0.95, 0.8, 0.95);
  glass.position.set(0, 0.86, 0.36);
  const boom = mesh(new ConeGeometry(0.1, 1.2, 8), '#F28B82');
  boom.rotation.x = -Math.PI / 2;
  boom.position.set(0, 0.88, -0.98);
  const fin = flat(
    [
      [0, 0],
      [0.28, 0],
      [0.16, 0.42],
      [0, 0.42],
    ],
    0.045,
    '#FFFDF6',
  );
  fin.rotation.y = Math.PI / 2;
  fin.position.set(0, 0.9, -1.5);
  root.add(body, stripe, glass, boom, fin);
  // skids and struts
  const skids: Mesh[] = [];
  for (const s of [-1, 1]) {
    skids.push(bar(v(s * 0.3, 0.14, -0.55), v(s * 0.3, 0.14, 0.55), 0.028, INK));
    skids.push(bar(v(s * 0.3, 0.14, -0.3), v(s * 0.2, 0.5, -0.25), 0.02, INK));
    skids.push(bar(v(s * 0.3, 0.14, 0.3), v(s * 0.2, 0.5, 0.3), 0.02, INK));
  }
  root.add(merged(skids, INK));
  root.add(bar(v(0, 1.1, 0), v(0, 1.3, 0), 0.04, INK));
  const rotor = new Group();
  rotor.position.y = 1.32;
  const bladeA = mesh(new BoxGeometry(1.9, 0.02, 0.1), INK);
  const bladeB = mesh(new BoxGeometry(0.1, 0.02, 1.9), INK);
  rotor.add(merged([bladeA, bladeB], INK), rotorDisc(0.95));
  root.add(rotor);
  const tail = new Group();
  tail.position.set(0.06, 1.0, -1.55);
  tail.add(mesh(new BoxGeometry(0.02, 0.5, 0.05), INK), mesh(new BoxGeometry(0.02, 0.05, 0.5), INK));
  root.add(tail);
  return {
    root,
    procClips: {
      fly: (t) => {
        rotor.rotation.y = t * 22;
        tail.rotation.x = t * 30;
        root.rotation.x = 0.06 + Math.sin(t * 1.3) * 0.015;
        root.rotation.z = Math.sin(t * 0.9) * 0.02;
      },
    },
  };
}

// A goose in flight: a heavier bird than the gull, a black neck and head, grey wings with dark
// tips.
function goose(): ReturnType<Factory> {
  const root = new Group();
  const body = mesh(new SphereGeometry(0.16, 8, 6), '#D8CFC6');
  body.scale.set(0.8, 0.75, 1.9);
  body.position.y = 0.5;
  const neck = bar(v(0, 0.52, 0.2), v(0, 0.6, 0.5), 0.045, '#4A4038');
  const head = mesh(new SphereGeometry(0.07, 8, 6), '#4A4038');
  head.position.set(0, 0.61, 0.54);
  const beak = mesh(new ConeGeometry(0.03, 0.1, 6), '#F6B26B');
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.6, 0.62);
  root.add(body, neck, head, beak);
  const wings: Group[] = [];
  for (const side of [-1, 1] as const) {
    const w = new Group();
    w.position.set(side * 0.06, 0.54, 0);
    // a long swept wing, broad at the shoulder and ending in dark feathers
    const blade = flat(
      [
        [0.0, 0.1],
        [0.45, 0.16],
        [0.92, 0.0],
        [0.84, -0.1],
        [0.5, -0.05],
        [0.0, -0.14],
      ].map(([x, y]) => [x! * side, y!] as [number, number]),
      0.022,
      '#BDB1A6',
    );
    const tip = flat(
      [
        [0.66, 0.06],
        [0.98, -0.02],
        [0.9, -0.12],
        [0.6, -0.06],
      ].map(([x, y]) => [x! * side, y!] as [number, number]),
      0.024,
      '#5A4A40',
    );
    blade.rotation.x = Math.PI / 2;
    tip.rotation.x = Math.PI / 2;
    w.add(blade, tip);
    root.add(w);
    wings.push(w);
  }
  return {
    root,
    procClips: {
      flap: (t) => {
        const a = 0.15 + Math.sin(t * 6.5) * 0.55;
        wings[0]!.rotation.z = -a;
        wings[1]!.rotation.z = a;
        body.position.y = 0.5 + Math.sin(t * 6.5 - 0.6) * 0.02;
      },
    },
  };
}

/** A bat: small and dark, ragged wings that beat fast */
function bat(): ReturnType<Factory> {
  const root = new Group();
  const ink = '#2E2B3D';
  const body = mesh(new SphereGeometry(0.1, 8, 6), ink);
  body.scale.set(0.8, 0.9, 1.3);
  body.position.y = 0.5;
  const earL = mesh(new ConeGeometry(0.035, 0.09, 4), ink);
  earL.position.set(-0.05, 0.62, 0.07);
  const earR = mesh(new ConeGeometry(0.035, 0.09, 4), ink);
  earR.position.set(0.05, 0.62, 0.07);
  root.add(body, earL, earR);
  const wings: Group[] = [];
  for (const side of [-1, 1] as const) {
    const w = new Group();
    w.position.set(side * 0.05, 0.52, 0);
    // a scalloped wing: arm, three fingers and the membrane between them
    const m = flat(
      [
        [0, 0.05],
        [0.34, 0.12],
        [0.58, 0.02],
        [0.5, -0.06],
        [0.42, -0.02],
        [0.34, -0.12],
        [0.24, -0.06],
        [0.14, -0.14],
        [0, -0.08],
      ].map(([x, y]) => [x! * side, y!] as [number, number]),
      0.02,
      ink,
    );
    m.rotation.x = Math.PI / 2;
    w.add(m);
    root.add(w);
    wings.push(w);
  }
  return {
    root,
    procClips: {
      flap: (t) => {
        const a = Math.sin(t * 15) * 0.75;
        wings[0]!.rotation.z = -a;
        wings[1]!.rotation.z = a;
        root.position.y = Math.sin(t * 15 - 0.8) * 0.02;
      },
    },
  };
}

function butterfly(wing: string, edge: string): Factory {
  return () => {
    const root = new Group();
    const body = mesh(new CylinderGeometry(0.018, 0.018, 0.2, 6), INK);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.5;
    root.add(body);
    const wings: Group[] = [];
    for (const side of [-1, 1] as const) {
      const w = new Group();
      w.position.set(0, 0.5, 0);
      const upper = flat(
        [
          [0, 0.02],
          [0.12, 0.17],
          [0.3, 0.2],
          [0.34, 0.08],
          [0.18, -0.02],
        ].map(([x, y]) => [x! * side, y!] as [number, number]),
        0.012,
        wing,
      );
      const lower = flat(
        [
          [0, -0.01],
          [0.2, -0.04],
          [0.24, -0.14],
          [0.1, -0.2],
          [0, -0.08],
        ].map(([x, y]) => [x! * side, y!] as [number, number]),
        0.012,
        edge,
      );
      w.add(upper, lower);
      w.rotation.order = 'ZYX';
      root.add(w);
      wings.push(w);
    }
    // the wing shapes lie in the x-y plane (a butterfly seen from the front): lay them flat so they
    // beat up and down
    for (const w of wings) for (const c of w.children) c.rotation.x = Math.PI / 2;
    return {
      root,
      procClips: {
        flap: (t) => {
          const a = 0.15 + Math.abs(Math.sin(t * 9)) * 1.0;
          wings[0]!.rotation.z = a;
          wings[1]!.rotation.z = -a;
          root.position.y = Math.sin(t * 9) * 0.03;
        },
      },
    };
  };
}

function swan(): ReturnType<Factory> {
  const root = new Group();
  const white = '#FFFDF6';
  const body = mesh(new SphereGeometry(0.4, 14, 10), white);
  body.scale.set(0.82, 0.62, 1.35);
  body.position.y = 0.34;
  const tail = mesh(new ConeGeometry(0.17, 0.4, 8), white);
  tail.rotation.x = -Math.PI / 2 - 0.35;
  tail.position.set(0, 0.5, -0.62);
  const wingL = mesh(new SphereGeometry(0.3, 10, 8), '#EDE7DB');
  wingL.scale.set(0.3, 0.55, 1);
  wingL.position.set(-0.3, 0.5, -0.05);
  wingL.rotation.z = 0.2;
  const wingR = mesh(new SphereGeometry(0.3, 10, 8), '#EDE7DB');
  wingR.scale.set(0.3, 0.55, 1);
  wingR.position.set(0.3, 0.5, -0.05);
  wingR.rotation.z = -0.2;
  root.add(body, tail, wingL, wingR);
  // an S of a neck: spheres along a curve, then the head and a beak
  const neck = new Group();
  neck.position.set(0, 0.5, 0.42);
  const curve: [number, number, number][] = [
    [0, 0.0, 0],
    [0, 0.2, 0.1],
    [0, 0.42, 0.14],
    [0, 0.62, 0.1],
    [0, 0.8, 0.03],
    [0, 0.92, 0.0],
  ];
  const links: Mesh[] = [];
  for (let i = 0; i + 1 < curve.length; i++) {
    const a = curve[i]!;
    const b = curve[i + 1]!;
    links.push(bar(v(...a), v(...b), 0.07, white));
    const joint = mesh(new SphereGeometry(0.07, 8, 6), white);
    joint.position.set(...b);
    links.push(joint);
  }
  neck.add(merged(links, white));
  const head = mesh(new SphereGeometry(0.095, 10, 8), white);
  head.position.set(0, 0.96, 0.03);
  const beak = mesh(new ConeGeometry(0.045, 0.2, 6), '#F6B26B');
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.94, 0.16);
  const eye = mesh(new SphereGeometry(0.02, 6, 6), INK);
  eye.position.set(0.06, 0.99, 0.07);
  const eye2 = mesh(new SphereGeometry(0.02, 6, 6), INK);
  eye2.position.set(-0.06, 0.99, 0.07);
  neck.add(head, beak, eye, eye2);
  root.add(neck);
  return {
    root,
    procClips: {
      glide: (t) => {
        neck.rotation.x = Math.sin(t * 1.1) * 0.07;
        neck.rotation.y = Math.sin(t * 0.7 + 1) * 0.12;
        root.rotation.z = Math.sin(t * 1.7) * 0.015;
      },
    },
  };
}

function paperBoat(): ReturnType<Factory> {
  const root = new Group();
  const hull = slab(
    [
      [-0.2, -0.55],
      [0.2, -0.55],
      [0.14, 0.05],
      [0, 0.5],
      [-0.14, 0.05],
    ],
    0.22,
    '#FFFDF6',
  );
  hull.position.y = 0;
  const keel = flat(
    [
      [-0.55, 0.22],
      [0.55, 0.22],
      [0.38, 0],
      [-0.38, 0],
    ],
    0.3,
    '#F6EBD8',
  );
  keel.rotation.y = Math.PI / 2;
  keel.position.y = 0;
  const sail = flat(
    [
      [-0.32, 0.22],
      [0.32, 0.22],
      [0, 0.78],
    ],
    0.03,
    '#FFFDF6',
  );
  sail.rotation.y = Math.PI / 2;
  root.add(hull, keel, sail);
  return { root };
}

function rowboat(): ReturnType<Factory> {
  const root = new Group();
  const hull = slab(
    [
      [-0.34, -1.0],
      [0.34, -1.0],
      [0.46, -0.1],
      [0.34, 0.8],
      [0, 1.25],
      [-0.34, 0.8],
      [-0.46, -0.1],
    ],
    0.34,
    '#D9A877',
  );
  hull.position.y = -0.06;
  const inside = slab(
    [
      [-0.28, -0.9],
      [0.28, -0.9],
      [0.38, -0.1],
      [0.28, 0.7],
      [0, 1.08],
      [-0.28, 0.7],
      [-0.38, -0.1],
    ],
    0.02,
    '#A9794F',
  );
  inside.position.y = 0.27;
  const stripe = slab(
    [
      [-0.35, -1.0],
      [0.35, -1.0],
      [0.47, -0.1],
      [0.35, 0.8],
      [0, 1.27],
      [-0.35, 0.8],
      [-0.47, -0.1],
    ],
    0.05,
    '#74B9E8',
  );
  stripe.position.y = 0.19;
  root.add(hull, stripe, inside);
  const seat = mesh(new BoxGeometry(0.7, 0.05, 0.2), '#A9794F');
  seat.position.set(0, 0.3, -0.1);
  root.add(seat);
  // the fisherman
  const torso = mesh(new CylinderGeometry(0.15, 0.18, 0.42, 10), '#F28B82');
  torso.position.set(0, 0.55, -0.1);
  const head = mesh(new SphereGeometry(0.12, 10, 8), '#E0A987');
  head.position.set(0, 0.89, -0.08);
  const brim = mesh(new CylinderGeometry(0.28, 0.28, 0.025, 14), '#E8C547');
  brim.position.set(0, 0.97, -0.08);
  const crown = mesh(new CylinderGeometry(0.1, 0.12, 0.12, 10), '#E8C547');
  crown.position.set(0, 1.03, -0.08);
  const legs = mesh(new BoxGeometry(0.26, 0.12, 0.36), '#46505E');
  legs.position.set(0, 0.38, 0.1);
  root.add(torso, head, brim, crown, legs);
  // the rod: from the hands out over the bow, with its line and a red float
  const rod = new Group();
  rod.position.set(0.12, 0.62, 0.12);
  const shaft = bar(v(0, 0, 0), v(0.12, 0.55, 1.0), 0.016, INK);
  rod.add(shaft);
  const line = bar(v(0.12, 0.55, 1.0), v(0.12, -0.5, 1.05), 0.005, '#FFFDF6');
  const bob = mesh(new SphereGeometry(0.035, 8, 6), '#F28B82');
  bob.position.set(0.12, -0.52, 1.05);
  rod.add(line, bob);
  root.add(rod);
  const armR = bar(v(0.13, 0.7, -0.1), v(0.14, 0.62, 0.12), 0.04, '#F28B82');
  const armL = bar(v(-0.13, 0.7, -0.1), v(0.06, 0.6, 0.1), 0.04, '#F28B82');
  root.add(armR, armL);
  return {
    root,
    procClips: {
      fish: (t) => {
        rod.rotation.x = Math.sin(t * 0.8) * 0.035 - 0.02;
        bob.position.y = -0.52 + Math.sin(t * 2.1) * 0.012;
      },
    },
  };
}

// A kayak with a paddler: the double paddle dips left and right in turn.
function kayak(paint: string): Factory {
  return () => {
    const root = new Group();
    const hull = mesh(new SphereGeometry(0.2, 12, 8), paint);
    hull.scale.set(0.95, 0.5, 6.4);
    hull.position.y = 0.04;
    const deck = mesh(new SphereGeometry(0.2, 12, 8), '#FFFDF6');
    deck.scale.set(0.8, 0.35, 3.2);
    deck.position.set(0, 0.1, 0.1);
    root.add(hull, deck);
    const torso = mesh(new CylinderGeometry(0.13, 0.16, 0.38, 10), '#74B9E8');
    torso.position.set(0, 0.36, 0);
    const head = mesh(new SphereGeometry(0.1, 10, 8), '#E0A987');
    head.position.set(0, 0.67, 0.02);
    const cap = mesh(new SphereGeometry(0.108, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#F6D37A');
    cap.position.set(0, 0.68, 0.02);
    root.add(torso, head, cap);
    const paddle = new Group();
    paddle.position.set(0, 0.5, 0.18);
    paddle.add(bar(v(-0.8, 0, 0), v(0.8, 0, 0), 0.016, INK));
    for (const s of [-1, 1]) {
      const blade = mesh(new SphereGeometry(0.12, 8, 6), '#F28B82');
      blade.scale.set(0.35, 0.09, 1.1);
      blade.position.set(s * 0.82, 0, 0);
      paddle.add(blade);
    }
    root.add(paddle);
    return {
      root,
      procClips: {
        paddle: (t) => {
          paddle.rotation.z = Math.sin(t * 2.6) * 0.42;
          paddle.rotation.y = Math.cos(t * 2.6) * 0.15;
          torso.rotation.z = Math.sin(t * 2.6) * 0.05;
          root.rotation.z = Math.sin(t * 1.4) * 0.02;
        },
      },
    };
  };
}

function parachute(): ReturnType<Factory> {
  const root = new Group();
  const hang = new Group();
  hang.position.y = 2.1;
  const canopy = mesh(new SphereGeometry(0.95, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#F28B82');
  canopy.scale.set(1, 0.7, 1);
  canopy.position.y = 0.2;
  const band = mesh(new SphereGeometry(0.955, 16, 3, 0, Math.PI * 2, Math.PI * 0.18, Math.PI * 0.12), '#FFFDF6');
  band.scale.set(1, 0.7, 1);
  band.position.y = 0.2;
  hang.add(canopy, band);
  const cords: Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cords.push(bar(v(Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9), v(0, -1.1, 0), 0.008, INK));
  }
  hang.add(merged(cords, INK));
  const crate = mesh(new BoxGeometry(0.34, 0.28, 0.34), '#D9A877');
  crate.position.y = -1.25;
  const tape = mesh(new BoxGeometry(0.35, 0.285, 0.06), '#F6EBD8');
  tape.position.y = -1.25;
  hang.add(crate, tape);
  root.add(hang);
  return {
    root,
    procClips: {
      sway: (t) => {
        hang.rotation.z = Math.sin(t * 1.3) * 0.09;
        hang.rotation.x = Math.sin(t * 0.9 + 1) * 0.05;
      },
    },
  };
}

function umbrellaWalker(coat: string, umbrella: string): Factory {
  return () => {
    const root = new Group();
    const skin = '#E0A987';
    const torso = mesh(new CylinderGeometry(0.16, 0.2, 0.5, 10), coat);
    torso.position.set(0, 0.64, 0);
    const head = mesh(new SphereGeometry(0.13, 10, 8), skin);
    head.position.set(0, 1.0, 0.01);
    const hood = mesh(new SphereGeometry(0.145, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), coat);
    hood.position.set(0, 1.02, -0.01);
    const boots = [-1, 1].map(() => mesh(new BoxGeometry(0.1, 0.07, 0.17), '#3D3A46'));
    root.add(torso, head, hood);
    const legs: Group[] = [];
    for (const s of [-1, 1]) {
      const leg = new Group();
      leg.position.set(s * 0.08, 0.4, 0);
      const thigh = mesh(new CylinderGeometry(0.055, 0.05, 0.4, 8), '#46505E');
      thigh.position.y = -0.2;
      const boot = boots[s === -1 ? 0 : 1]!;
      boot.position.set(0, -0.4, 0.03);
      leg.add(thigh, boot);
      root.add(leg);
      legs.push(leg);
    }
    // the right hand is raised to the handle; the left arm hangs and swings
    const hand = v(0.26, 0.9, 0.05);
    const shoulder = v(0.17, 0.84, 0);
    root.add(bar(shoulder, v(0.27, 0.78, 0.02), 0.04, coat), bar(v(0.27, 0.78, 0.02), hand, 0.035, coat));
    const fist = mesh(new SphereGeometry(0.045, 8, 6), skin);
    fist.position.copy(hand);
    root.add(fist);
    const brolly = new Group();
    brolly.position.set(0.26, 0, 0.05);
    brolly.add(bar(v(0, 0.8, 0), v(0, 1.52, 0), 0.014, '#5A4636'));
    const canopy = mesh(new ConeGeometry(0.55, 0.24, 14), umbrella);
    canopy.position.y = 1.62;
    const rim = mesh(new CylinderGeometry(0.555, 0.555, 0.03, 14), '#FFFDF6');
    rim.position.y = 1.51;
    const tip = mesh(new SphereGeometry(0.025, 6, 6), '#5A4636');
    tip.position.y = 1.76;
    brolly.add(canopy, rim, tip);
    root.add(brolly);
    const armL = new Group();
    armL.position.set(-0.17, 0.84, 0);
    armL.add(bar(v(0, 0, 0), v(-0.03, -0.3, 0), 0.038, coat));
    root.add(armL);
    return {
      root,
      procClips: {
        walk: (t) => {
          const a = Math.sin(t * 5.4);
          legs[0]!.rotation.x = a * 0.6;
          legs[1]!.rotation.x = -a * 0.6;
          armL.rotation.x = -a * 0.5;
          root.position.y = Math.abs(Math.cos(t * 5.4)) * 0.025;
          brolly.rotation.z = Math.sin(t * 2.7) * 0.025;
        },
      },
    };
  };
}

let flameMaterials: { outer: MeshBasicMaterial; inner: MeshBasicMaterial } | null = null;
function campfire(): ReturnType<Factory> {
  if (!flameMaterials) {
    flameMaterials = {
      outer: new MeshBasicMaterial({ color: new Color('#FF9A3C').multiplyScalar(1.15), toneMapped: false }),
      inner: new MeshBasicMaterial({ color: new Color('#FFD866').multiplyScalar(1.2), toneMapped: false }),
    };
  }
  const root = new Group();
  const logs: Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.3;
    logs.push(bar(v(Math.cos(a) * 0.26, 0.05, Math.sin(a) * 0.26), v(-Math.cos(a) * 0.26, 0.12, -Math.sin(a) * 0.26), 0.045, '#8A5A3C'));
  }
  root.add(merged(logs, '#8A5A3C'));
  const stones: Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const s = mesh(new SphereGeometry(0.07, 6, 5), '#B9B5C9');
    s.scale.set(1, 0.6, 1);
    s.position.set(Math.cos(a) * 0.4, 0.03, Math.sin(a) * 0.4);
    stones.push(s);
  }
  root.add(merged(stones, '#B9B5C9'));
  const outer = new Mesh(new ConeGeometry(0.2, 0.55, 8), flameMaterials.outer);
  outer.position.y = 0.34;
  const inner = new Mesh(new ConeGeometry(0.11, 0.34, 8), flameMaterials.inner);
  inner.position.y = 0.24;
  for (const m of [outer, inner]) {
    m.userData.noAO = true;
    m.userData.ownGeometry = true;
  }
  root.add(outer, inner);
  return {
    root,
    procClips: {
      burn: (t) => {
        const f = 1 + Math.sin(t * 11) * 0.1 + Math.sin(t * 17.3) * 0.06;
        outer.scale.set(1 - (f - 1) * 0.5, f, 1 - (f - 1) * 0.5);
        inner.scale.set(1 + (f - 1) * 0.6, 1.05 + (f - 1) * 1.3, 1 + (f - 1) * 0.6);
        outer.rotation.y = t * 1.5;
      },
    },
  };
}

export const EXTRA_PROC: Record<string, Factory> = {
  helicopter,
  goose,
  bat,
  butterfly: butterfly('#F6B26B', '#F28B82'),
  'butterfly-b': butterfly('#74B9E8', '#C19BE0'),
  'butterfly-c': butterfly('#F6D37A', '#FFFDF6'),
  swan,
  'paper-boat': paperBoat,
  rowboat,
  kayak: kayak('#F28B82'),
  'kayak-b': kayak('#74B9E8'),
  parachute,
  'umbrella-walker': umbrellaWalker('#E8C547', '#74B9E8'),
  'umbrella-walker-b': umbrellaWalker('#74B9E8', '#F28B82'),
  'umbrella-walker-c': umbrellaWalker('#7CC9A2', '#E8C547'),
  campfire,
};
