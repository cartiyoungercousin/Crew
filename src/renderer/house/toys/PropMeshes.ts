// The loose props of the bot lots (Crew House)

import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three';
import type { PropKind } from '@shared/house/botLots';
import { toonMaterial } from '../../office/scene/style/toon';
import type { Body } from './physics';

const geos = new Map<string, BufferGeometry>();
function geo<T extends BufferGeometry>(key: string, make: () => T): T {
  let g = geos.get(key);
  if (!g) {
    g = make();
    geos.set(key, g);
  }
  return g as T;
}

function part(g: BufferGeometry, color: string, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(g, toonMaterial(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.userData.noAO = true;
  return m;
}

function bin(): Group {
  const g = new Group();
  g.add(
    part(
      geo('bin-body', () => new CylinderGeometry(0.27, 0.22, 0.72, 14)),
      '#7FA8C9',
      0,
      0.36,
      0,
    ),
  );
  g.add(
    part(
      geo('bin-rim', () => new CylinderGeometry(0.3, 0.3, 0.06, 14)),
      '#5C86A8',
      0,
      0.74,
      0,
    ),
  );
  g.add(
    part(
      geo('bin-lid', () => new CylinderGeometry(0.27, 0.29, 0.07, 14)),
      '#9DC1DE',
      0,
      0.8,
      0,
    ),
  );
  g.add(
    part(
      geo('bin-knob', () => new SphereGeometry(0.06, 8, 6)),
      '#5C86A8',
      0,
      0.86,
      0,
    ),
  );
  return g;
}

function ball(): Group {
  const g = new Group();
  g.add(
    part(
      geo('ball', () => new SphereGeometry(0.24, 16, 12)),
      '#F28B82',
      0,
      0.24,
      0,
    ),
  );
  // two stripes so the roll can be seen
  const stripe = geo('ball-stripe', () => new TorusGeometry(0.241, 0.022, 6, 24));
  const a = part(stripe, '#FFF1D6', 0, 0.24, 0);
  const b = part(stripe, '#FFF1D6', 0, 0.24, 0);
  b.rotation.y = Math.PI / 2;
  g.add(a, b);
  return g;
}

function gnome(): Group {
  const g = new Group();
  g.add(
    part(
      geo('gnome-body', () => new CylinderGeometry(0.14, 0.2, 0.34, 10)),
      '#6F9FD8',
      0,
      0.17,
      0,
    ),
  );
  g.add(
    part(
      geo('gnome-belly', () => new SphereGeometry(0.17, 10, 8)),
      '#6F9FD8',
      0,
      0.3,
      0.02,
    ),
  );
  g.add(
    part(
      geo('gnome-beard', () => new ConeGeometry(0.14, 0.3, 10)),
      '#FFF1D6',
      0,
      0.37,
      0.1,
    ),
  );
  g.add(
    part(
      geo('gnome-nose', () => new SphereGeometry(0.04, 8, 6)),
      '#F2B09A',
      0,
      0.47,
      0.15,
    ),
  );
  g.add(
    part(
      geo('gnome-hat', () => new ConeGeometry(0.15, 0.36, 10)),
      '#E05A5A',
      0,
      0.66,
      0,
    ),
  );
  return g;
}

function chair(): Group {
  const g = new Group();
  const seat = geo('chair-seat', () => new BoxGeometry(0.56, 0.05, 0.5));
  const back = geo('chair-back', () => new BoxGeometry(0.56, 0.5, 0.05));
  const leg = geo('chair-leg', () => new BoxGeometry(0.05, 0.42, 0.05));
  g.add(part(seat, '#F6D06F', 0, 0.42, 0));
  const b = part(back, '#F6D06F', 0, 0.68, -0.24);
  b.rotation.x = -0.18;
  g.add(b);
  for (const x of [-0.25, 0.25])
    for (const z of [-0.22, 0.22]) g.add(part(leg, '#B98F62', x, 0.21, z));
  // a striped cushion
  g.add(
    part(
      geo('chair-pad', () => new BoxGeometry(0.5, 0.04, 0.44)),
      '#7CC9A2',
      0,
      0.465,
      0,
    ),
  );
  return g;
}

function cone(): Group {
  const g = new Group();
  g.add(
    part(
      geo('cone-base', () => new BoxGeometry(0.4, 0.04, 0.4)),
      '#F28B4A',
      0,
      0.02,
      0,
    ),
  );
  g.add(
    part(
      geo('cone-body', () => new ConeGeometry(0.15, 0.56, 12)),
      '#F28B4A',
      0,
      0.32,
      0,
    ),
  );
  g.add(
    part(
      geo('cone-band', () => new CylinderGeometry(0.088, 0.108, 0.1, 12)),
      '#FFF1D6',
      0,
      0.32,
      0,
    ),
  );
  return g;
}

function bike(): Group {
  const g = new Group();
  const wheel = geo('bike-wheel', () => new TorusGeometry(0.33, 0.028, 6, 22));
  for (const z of [-0.42, 0.42]) {
    const w = part(wheel, '#4A3B32', 0, 0.36, z);
    w.rotation.y = Math.PI / 2;
    g.add(w);
  }
  const bar = geo('bike-bar', () => new BoxGeometry(0.04, 0.04, 0.9));
  const frame = part(bar, '#74B9E8', 0, 0.55, 0);
  frame.rotation.x = -0.05;
  g.add(frame);
  const down = part(
    geo('bike-down', () => new BoxGeometry(0.04, 0.5, 0.04)),
    '#74B9E8',
    0,
    0.5,
    0.18,
  );
  down.rotation.x = 0.6;
  g.add(down);
  g.add(
    part(
      geo('bike-seat', () => new BoxGeometry(0.12, 0.05, 0.24)),
      '#4A3B32',
      0,
      0.78,
      -0.3,
    ),
  );
  g.add(
    part(
      geo('bike-post', () => new BoxGeometry(0.03, 0.3, 0.03)),
      '#CFD3DC',
      0,
      0.62,
      -0.3,
    ),
  );
  g.add(
    part(
      geo('bike-stem', () => new BoxGeometry(0.03, 0.34, 0.03)),
      '#CFD3DC',
      0,
      0.7,
      0.4,
    ),
  );
  g.add(
    part(
      geo('bike-handle', () => new BoxGeometry(0.5, 0.03, 0.03)),
      '#4A3B32',
      0,
      0.86,
      0.4,
    ),
  );
  return g;
}

const BUILDERS: Record<PropKind, () => Group> = { bin, ball, gnome, chair, cone, bike };

export function makePropMesh(kind: PropKind): Group {
  const g = BUILDERS[kind]();
  g.name = `Prop:${kind}`;
  return g;
}

const _q = new Quaternion();
const _qy = new Quaternion();
const _axis = new Vector3();
const _up = new Vector3(0, 1, 0);

export function poseProp(group: Group, b: Body, groundY: number): void {
  const tip = b.tip;
  // tip over toward `tipDir`: a rotation about the horizontal axis perpendicular to it
  _axis.set(Math.cos(b.tipDir), 0, -Math.sin(b.tipDir));
  _q.setFromAxisAngle(_axis, tip);
  _qy.setFromAxisAngle(_up, b.yaw);
  group.quaternion.copy(_qy).multiply(_q);
  if (b.spec.round) {
    // a ball rolls: spin about the axis across its travel
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0.01) {
      _axis.set(b.vz / sp, 0, -b.vx / sp);
      _q.setFromAxisAngle(_axis, b.roll);
      group.quaternion.copy(_q);
    }
  }
  // a toppled prop rests on its side: lift it by what its radius gives
  const lift = b.spec.round ? 0 : Math.sin(tip) * b.spec.radius * 0.6;
  group.position.set(b.x, groundY + b.y + lift, b.z);
}
