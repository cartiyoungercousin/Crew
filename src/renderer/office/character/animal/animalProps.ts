import { Group } from 'three';
import { DESK_TOP_Y } from '../../scene/deskLayout';
import { loadToonProp } from '../propModel';

const LAPTOP_COLORS = {
  laptop_shell: '#C7BFB2',
  laptop_dark: '#8E8579',
  laptop_keys: '#E7E1D6',
  lit_laptop_screen: '#CFE9F7',
  laptop_code: '#74B9E8',
};
const PENCIL_COLORS = {
  pencil_body: '#E8C547',
  pencil_wood: '#F4D9B0',
  pencil_lead: '#4A4547',
  pencil_eraser: '#F2A9A0',
};

const LAYOUT = {
  pug: { laptop: { x: 0.8, z: 2.2, scale: 0.85 }, pencil: { x: 0.9, z: 1.55 } },
  cat: { laptop: { x: 0.64, z: 1.78, scale: 0.8 }, pencil: { x: 0.9, z: 1.42 } },
} as const;

// The pencil's life: rests, the cat swats it, it rolls to the desk's edge, falls, lies there, comes
// back
type PencilPhase = 'rest' | 'roll' | 'fall' | 'lie' | 'back';
const ROLL_SECONDS = 0.45;
const FALL_SECONDS = 0.5;
const LIE_SECONDS = 2.2;
const BACK_SECONDS = 0.4;
const SWAT_AT = 1.35;
const DESK_EDGE_X = 1.02;

export class AnimalProps {
  readonly group = new Group();
  private readonly laptop = new Group();
  private readonly pencil = new Group();
  private readonly home: { x: number; z: number };
  private amount = 0;
  private phase: PencilPhase = 'rest';
  private phaseTime = 0;
  private lastSig = false;
  private swatDone = false;
  private disposed = false;

  constructor(
    species: 'pug' | 'cat',
    private readonly withPencil: boolean,
  ) {
    const spot = LAYOUT[species];
    this.group.name = 'AnimalProps';
    this.laptop.position.set(spot.laptop.x, DESK_TOP_Y + 0.022, spot.laptop.z);
    this.laptop.rotation.y = Math.PI / 2;
    this.laptop.scale.setScalar(0.001);
    this.home = spot.pencil;
    this.pencil.position.set(this.home.x, DESK_TOP_Y + 0.01, this.home.z);
    this.pencil.visible = withPencil;
    this.group.add(this.laptop, this.pencil);
    void loadToonProp('props/laptop/laptop', LAPTOP_COLORS).then((root) => {
      if (root && !this.disposed) this.laptop.add(root);
    });
    if (withPencil) {
      void loadToonProp('props/pencil/pencil', PENCIL_COLORS).then((root) => {
        if (root && !this.disposed) this.pencil.add(root);
      });
    }
  }

  update(dt: number, up: number, signature: string | null, elapsed: number, scale = 0.85): void {
    const target = up > 0.6 ? 1 : 0;
    this.amount += (target - this.amount) * Math.min(1, dt * 8);
    this.laptop.scale.setScalar(Math.max(0.001, this.amount * scale));
    if (this.withPencil) this.stepPencil(dt, signature, elapsed);
  }

  private stepPencil(dt: number, signature: string | null, elapsed: number): void {
    const swatting = signature === 'knockPen';
    if (swatting && !this.lastSig) this.swatDone = false;
    this.lastSig = swatting;
    if (this.phase === 'rest') {
      this.pencil.position.set(this.home.x, DESK_TOP_Y + 0.01, this.home.z);
      this.pencil.rotation.set(0, 0, 0);
      this.pencil.scale.setScalar(1);
      if (swatting && !this.swatDone && elapsed >= SWAT_AT) {
        this.swatDone = true;
        this.setPhase('roll');
      }
      return;
    }
    this.phaseTime += dt;
    if (this.phase === 'roll') {
      const k = Math.min(1, this.phaseTime / ROLL_SECONDS);
      this.pencil.position.set(
        this.home.x + (DESK_EDGE_X - this.home.x) * k,
        DESK_TOP_Y + 0.01,
        this.home.z,
      );
      this.pencil.rotation.y = k * 1.2;
      if (k >= 1) this.setPhase('fall');
    } else if (this.phase === 'fall') {
      const k = Math.min(1, this.phaseTime / FALL_SECONDS);
      // over the edge, down to the floor with a tumble and one small bounce
      const y =
        DESK_TOP_Y * (1 - k * k) + 0.01 + Math.abs(Math.sin(k * Math.PI * 2.5)) * 0.05 * (1 - k);
      this.pencil.position.set(DESK_EDGE_X + 0.16 * k, y, this.home.z);
      this.pencil.rotation.set(k * 5, 1.2 + k * 2, k * 3);
      if (k >= 1) this.setPhase('lie');
    } else if (this.phase === 'lie') {
      if (this.phaseTime >= LIE_SECONDS) this.setPhase('back');
    } else {
      // shrink away and pop back onto the desk
      const k = Math.min(1, this.phaseTime / BACK_SECONDS);
      this.pencil.scale.setScalar(Math.max(0.001, 1 - k));
      if (k >= 1) this.setPhase('rest');
    }
  }

  private setPhase(phase: PencilPhase): void {
    this.phase = phase;
    this.phaseTime = 0;
  }

  // The pencil is somewhere other than on the desk (for the tests and the debug handle).
  get pencilPhase(): PencilPhase {
    return this.phase;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
  }
}
