// The hands the first-person view shows (Crew House)

import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { toonMaterial } from '../../office/scene/style/toon';

export const SKIN = '#F2C9A5';
export const SLEEVE = '#E8744A';
const CUFF = '#FFF1D6';
const Y = new Vector3(0, 1, 0);

function part(g: BufferGeometry, color: string): Mesh {
  const m = new Mesh(g, toonMaterial(color));
  m.userData.noAO = true;
  return m;
}

function along(
  r0: number,
  r1: number,
  len: number,
  dir: Vector3,
  at: Vector3,
  color: string,
): Mesh {
  const m = part(new CylinderGeometry(r1, r0, len, 10), color);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(Y, dir.clone().normalize()));
  m.position.copy(at);
  return m;
}

function sleeve(at: Vector3, sleeveColor = SLEEVE): Group {
  const g = new Group();
  const dir = new Vector3(0.42, -0.5, 0.76).normalize();
  g.add(along(0.04, 0.036, 0.46, dir, at.clone().addScaledVector(dir, 0.25), sleeveColor));
  g.add(along(0.043, 0.043, 0.035, dir, at.clone().addScaledVector(dir, 0.045), CUFF));
  return g;
}

export function fist(at: Vector3 = new Vector3(), sleeveColor = SLEEVE): Group {
  const g = new Group();
  g.name = 'Fist';
  const back = part(new BoxGeometry(0.085, 0.05, 0.075), SKIN);
  g.add(back);
  for (let i = 0; i < 4; i++) {
    const k = part(new SphereGeometry(0.0125, 8, 6), SKIN);
    k.position.set(-0.03 + i * 0.02, 0.02, -0.04);
    g.add(k);
    const f = part(new CylinderGeometry(0.0115, 0.0105, 0.06, 8), SKIN);
    f.rotation.x = Math.PI / 2;
    f.position.set(-0.03 + i * 0.02, -0.005, -0.045);
    g.add(f);
  }
  const thumb = part(new CylinderGeometry(0.0125, 0.0115, 0.05, 8), SKIN);
  thumb.rotation.set(Math.PI / 2, 0, 0.5);
  thumb.position.set(0.05, 0.012, -0.02);
  g.add(thumb);
  g.add(sleeve(new Vector3(0, 0, 0.03), sleeveColor));
  g.position.copy(at);
  return g;
}

export function cuppedHand(r: number, sleeveColor = SLEEVE): Group {
  const g = new Group();
  g.name = 'CuppedHand';
  const palm = part(new SphereGeometry(0.055, 12, 8), SKIN);
  palm.scale.set(1.25, 0.55, 1.1);
  palm.position.set(0.012, -r * 0.88, 0.02);
  g.add(palm);
  const finger = (az: number, lat: number, len: number, rad: number): void => {
    const d = new Vector3(
      Math.cos(lat) * Math.sin(az),
      Math.sin(lat),
      -Math.cos(lat) * Math.cos(az),
    );
    const t = new Vector3(
      -Math.sin(lat) * Math.sin(az),
      Math.cos(lat),
      Math.sin(lat) * Math.cos(az),
    );
    g.add(along(rad, rad * 0.9, len, t, d.clone().multiplyScalar(r + rad * 0.9), SKIN));
    const tip = part(new SphereGeometry(rad * 0.95, 8, 6), SKIN);
    tip.position.copy(
      d
        .clone()
        .multiplyScalar(r + rad * 0.9)
        .addScaledVector(t, len / 2),
    );
    g.add(tip);
  };
  // four fingers on the left and far side, going up from under the ball
  for (let i = 0; i < 4; i++) finger(-1.25 + i * 0.33, -0.42 + i * 0.04, 0.075, 0.0125);
  // the thumb on the right, a little toward the eye
  finger(1.35, -0.1, 0.07, 0.0145);
  g.add(sleeve(new Vector3(0.02, -r * 0.9, 0.05), sleeveColor));
  return g;
}
