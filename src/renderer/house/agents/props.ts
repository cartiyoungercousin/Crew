import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import { toonMaterial } from '../../office/scene/style/toon';

export type PropKind =
  | 'cue'
  | 'paddle'
  | 'pingpongBall'
  | 'basketball'
  | 'controller'
  | 'book'
  | 'wateringCan'
  | 'laptop'
  | 'stool'
  | 'drop';

export interface Prop {
  readonly group: Group;
  readonly kind: PropKind;
  screen?: MeshBasicMaterial;
  // The book's two page blocks (a page turn lifts the right one).
  pages?: { left: Mesh; right: Mesh };
  dispose(): void;
}

function make(kind: PropKind, build: (g: Group, own: BufferGeometry[]) => void): Prop {
  const group = new Group();
  group.name = `Prop:${kind}`;
  const own: BufferGeometry[] = [];
  build(group, own);
  group.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.userData.noAO = true;
    }
  });
  return {
    group,
    kind,
    dispose: () => {
      for (const g of own) g.dispose();
      group.removeFromParent();
    },
  };
}

function mesh(own: BufferGeometry[], geo: BufferGeometry, color: string): Mesh {
  own.push(geo);
  return new Mesh(geo, toonMaterial(color));
}

export function cue(): Prop {
  return make('cue', (g, own) => {
    const shaft = mesh(own, new CylinderGeometry(0.008, 0.016, 1.4, 8), '#D9A877');
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.7;
    const butt = mesh(own, new CylinderGeometry(0.016, 0.019, 0.5, 8), '#6B4A33');
    butt.rotation.x = Math.PI / 2;
    butt.position.z = 0.25;
    const tip = mesh(own, new CylinderGeometry(0.008, 0.008, 0.025, 8), '#74B9E8');
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 1.41;
    g.add(shaft, butt, tip);
  });
}

export function paddle(): Prop {
  return make('paddle', (g, own) => {
    const handle = mesh(own, new CylinderGeometry(0.014, 0.017, 0.1, 8), '#D9A877');
    handle.position.y = 0.0;
    const blade = mesh(own, new CylinderGeometry(0.085, 0.085, 0.012, 20), '#F28B82');
    blade.rotation.x = Math.PI / 2;
    blade.position.y = 0.12;
    // The wooden rim under the rubber.
    const rim = mesh(own, new CylinderGeometry(0.088, 0.088, 0.008, 20), '#D9A877');
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.12;
    g.add(handle, rim, blade);
  });
}

export function pingpongBall(): Prop {
  return make('pingpongBall', (g, own) => {
    g.add(mesh(own, new SphereGeometry(0.02, 10, 8), '#FFFDF6'));
  });
}

export function basketball(): Prop {
  return make('basketball', (g, own) => {
    g.add(mesh(own, new SphereGeometry(0.12, 16, 12), '#F08A5D'));
    for (const [rx, ry] of [
      [0, 0],
      [Math.PI / 2, 0],
      [0, Math.PI / 2],
    ] as const) {
      const seam = mesh(own, new TorusGeometry(0.1206, 0.0032, 5, 28), '#5A4636');
      seam.rotation.set(rx, ry, 0);
      g.add(seam);
    }
  });
}

export function controller(): Prop {
  return make('controller', (g, own) => {
    const body = mesh(own, new BoxGeometry(0.1, 0.03, 0.062), '#EFE7D6');
    g.add(body);
    for (const s of [1, -1]) {
      const grip = mesh(own, new CylinderGeometry(0.0195, 0.0165, 0.09, 10), '#EFE7D6');
      grip.rotation.x = Math.PI / 2;
      grip.rotation.z = s * 0.18;
      grip.position.set(s * 0.054, -0.006, -0.05);
      g.add(grip);
    }
    const stickL = mesh(own, new CylinderGeometry(0.0095, 0.0095, 0.012, 10), '#2B2A3A');
    stickL.position.set(0.031, 0.02, 0.012);
    const stickR = mesh(own, new CylinderGeometry(0.0095, 0.0095, 0.012, 10), '#2B2A3A');
    stickR.position.set(-0.016, 0.02, -0.014);
    g.add(stickL, stickR);
    for (const [x, z, c] of [
      [-0.034, 0.02, '#F28B82'],
      [-0.044, 0.01, '#74B9E8'],
      [-0.024, 0.01, '#E8C547'],
      [-0.034, 0.0, '#7CC9A2'],
    ] as const) {
      const b = mesh(own, new CylinderGeometry(0.0055, 0.0055, 0.008, 8), c);
      b.position.set(x, 0.018, z);
      g.add(b);
    }
    const dpad = mesh(own, new BoxGeometry(0.02, 0.008, 0.006), '#2B2A3A');
    dpad.position.set(0.02, 0.017, -0.014);
    const dpad2 = mesh(own, new BoxGeometry(0.006, 0.008, 0.02), '#2B2A3A');
    dpad2.position.copy(dpad.position);
    g.add(dpad, dpad2);
  });
}

export function book(): Prop {
  const pages = { left: null as Mesh | null, right: null as Mesh | null };
  const prop = make('book', (g, own) => {
    const cover = mesh(own, new BoxGeometry(0.31, 0.008, 0.215), '#8E9BEA');
    cover.position.y = -0.012;
    g.add(cover);
    const left = mesh(own, new BoxGeometry(0.145, 0.016, 0.205), '#FFF9EE');
    left.position.set(0.074, -0.002, 0);
    left.rotation.z = -0.07;
    const right = mesh(own, new BoxGeometry(0.145, 0.016, 0.205), '#FFF9EE');
    right.position.set(-0.074, -0.002, 0);
    right.rotation.z = 0.07;
    // Lines of text on the pages: a few thin darker strips.
    for (const [side, mirror] of [
      [left, 1],
      [right, -1],
    ] as const) {
      for (let i = 0; i < 5; i++) {
        const line = mesh(own, new BoxGeometry(0.1, 0.002, 0.006), '#D8CFC0');
        line.position.set(0, 0.009, -0.07 + i * 0.03);
        line.rotation.z = 0;
        void mirror;
        side.add(line);
      }
    }
    g.add(left, right);
    pages.left = left;
    pages.right = right;
  });
  prop.pages = { left: pages.left!, right: pages.right! };
  return prop;
}

export function wateringCan(): Prop {
  return make('wateringCan', (g, own) => {
    const body = mesh(own, new CylinderGeometry(0.075, 0.085, 0.16, 14), '#7CC9A2');
    body.position.y = 0.08;
    const spout = mesh(own, new CylinderGeometry(0.011, 0.02, 0.24, 8), '#7CC9A2');
    spout.rotation.x = Math.PI / 2 - 0.62;
    spout.position.set(0, 0.105, 0.16);
    const rose = mesh(own, new CylinderGeometry(0.03, 0.02, 0.025, 10), '#5FA873');
    rose.rotation.x = Math.PI / 2 - 0.62;
    rose.position.set(0, 0.185, 0.265);
    const handle = mesh(own, new TorusGeometry(0.06, 0.009, 6, 16, Math.PI * 1.3), '#5FA873');
    handle.rotation.y = Math.PI / 2;
    handle.rotation.x = -0.2;
    handle.position.set(0, 0.11, -0.075);
    const top = mesh(own, new CylinderGeometry(0.06, 0.075, 0.012, 14), '#5FA873');
    top.position.y = 0.16;
    g.add(body, spout, rose, handle, top);
  });
}

export function laptop(): Prop {
  const prop = make('laptop', (g, own) => {
    g.add(mesh(own, new BoxGeometry(0.34, 0.016, 0.24), '#DCD6CC'));
    const lid = mesh(own, new BoxGeometry(0.34, 0.01, 0.23), '#B8B0A4');
    lid.geometry.translate(0, 0, -0.115);
    lid.position.set(0, 0.008, -0.12);
    lid.rotation.x = 1.9;
    g.add(lid);
  });
  const glowMat = new MeshBasicMaterial({ color: '#BFD6F2', toneMapped: false });
  const plane = new PlaneGeometry(0.3, 0.19);
  const screen = new Mesh(plane, glowMat);
  screen.position.set(0, 0.125, -0.145);
  screen.rotation.x = -0.3;
  prop.group.add(screen);
  prop.screen = glowMat;
  const dispose = prop.dispose;
  prop.dispose = () => {
    plane.dispose();
    glowMat.dispose();
    dispose();
  };
  return prop;
}

export function stool(): Prop {
  return make('stool', (g, own) => {
    const top = mesh(own, new BoxGeometry(0.36, 0.04, 0.3), '#D9A877');
    top.position.y = 0.48;
    g.add(top);
    for (const [x, z] of [
      [0.14, 0.11],
      [-0.14, 0.11],
      [0.14, -0.11],
      [-0.14, -0.11],
    ] as const) {
      const leg = mesh(own, new BoxGeometry(0.04, 0.46, 0.04), '#B98A5E');
      leg.position.set(x, 0.23, z);
      g.add(leg);
    }
    const rung = mesh(own, new BoxGeometry(0.28, 0.025, 0.025), '#B98A5E');
    rung.position.set(0, 0.18, 0.11);
    g.add(rung);
  });
}

export function drop(): Prop {
  return make('drop', (g, own) => {
    g.add(mesh(own, new SphereGeometry(0.014, 6, 5), '#9ED9F0'));
  });
}

export const PROP_BUILDERS: Readonly<Record<PropKind, () => Prop>> = {
  cue,
  paddle,
  pingpongBall,
  basketball,
  controller,
  book,
  wateringCan,
  laptop,
  stool,
  drop,
};

export function propKindOf(id: string | undefined): PropKind | null {
  switch (id) {
    case 'cue':
      return 'cue';
    case 'paddle':
      return 'paddle';
    case 'ball':
      return 'basketball';
    case 'controller':
      return 'controller';
    case 'book':
      return 'book';
    case 'wateringCan':
      return 'wateringCan';
    default:
      return null;
  }
}
