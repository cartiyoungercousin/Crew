import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type CanvasTexture,
  type Texture,
} from 'three';
import {
  DOTS,
  CARD_H,
  CARD_W,
  CODE_BODY,
  STRIP_H,
  TRACK,
  makeBrightDot,
  makeCardTexture,
  makeCodeStrip,
  makeSleepMoon,
  makeSweepBlock,
} from './stateScreenDraw';
import { SCROLL_PER_S, cardGain, dotLit, sweep01, triangle, type CueScreen } from './stateCues';

export type CueMotionLevel = 'full' | 'lean' | 'still';

const cards = new Map<string, CanvasTexture>();
let parts: {
  strip: CanvasTexture;
  sweep: CanvasTexture;
  dot: CanvasTexture;
  moon: CanvasTexture;
  plane: PlaneGeometry;
} | null = null;

function cardTexture(screen: Exclude<CueScreen, 'none'>): CanvasTexture {
  let t = cards.get(screen);
  if (!t) {
    t = makeCardTexture(screen);
    cards.set(screen, t);
  }
  return t;
}

function sharedParts(): NonNullable<typeof parts> {
  if (!parts) {
    const plane = new PlaneGeometry(1, 1);
    plane.userData.crewKeep = true;
    parts = {
      strip: makeCodeStrip(),
      sweep: makeSweepBlock(),
      dot: makeBrightDot(),
      moon: makeSleepMoon(),
      plane,
    };
  }
  return parts;
}

export function disposeStateScreenShared(): void {
  for (const t of cards.values()) t.dispose();
  cards.clear();
  if (parts) {
    for (const t of [parts.strip, parts.sweep, parts.dot, parts.moon]) t.dispose();
    parts.plane.dispose();
    parts = null;
  }
}

/** Pixels of the card to display units */
const X = (px: number, w: number): number => (px / CARD_W - 0.5) * w;
const Y = (py: number, h: number): number => (0.5 - py / CARD_H) * h;

function basic(map: Texture | null, transparent: boolean): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ map, transparent, depthWrite: false });
  m.toneMapped = false;
  return m;
}

export class StateScreen {
  readonly group = new Group();
  private readonly w: number;
  private readonly h: number;
  private readonly cardMat: MeshBasicMaterial;
  private readonly card: Mesh;
  private readonly scroll: Mesh;
  private readonly sweep: Mesh;
  private readonly hop: Mesh;
  private readonly moon: Mesh;
  private readonly scrollMat: MeshBasicMaterial;
  private readonly sweepMat: MeshBasicMaterial;
  private readonly moonMat: MeshBasicMaterial;
  private readonly scrollTex: Texture;
  private readonly sweepTex: Texture;
  private readonly phase: number;
  private screen: CueScreen = 'none';

  constructor(w: number, h: number, z: number, phase: number) {
    const p = sharedParts();
    this.w = w;
    this.h = h;
    this.phase = phase;
    this.group.name = 'StateScreen';
    this.group.rotation.y = Math.PI;
    this.group.position.z = z;
    this.group.visible = false;

    this.cardMat = basic(null, false);
    this.card = new Mesh(p.plane, this.cardMat);
    this.card.scale.set(w, h, 1);
    this.group.add(this.card);

    // the code lines: a copy of the shared strip with its own scroll position, showing about half
    // of it at a time
    this.scrollTex = p.strip.clone();
    this.scrollTex.needsUpdate = true;
    this.scrollTex.repeat.set(1, CODE_BODY.h / STRIP_H);
    this.scrollMat = basic(this.scrollTex, true);
    this.scroll = new Mesh(p.plane, this.scrollMat);
    this.scroll.scale.set((CODE_BODY.w / CARD_W) * w, (CODE_BODY.h / CARD_H) * h, 1);
    this.scroll.position.set(
      X(CODE_BODY.x + CODE_BODY.w / 2, w),
      Y(CODE_BODY.y + CODE_BODY.h / 2, h),
      0.0008,
    );
    this.group.add(this.scroll);

    // the progress block: a copy of the wrapping strip, moved along the track by its offset
    this.sweepTex = p.sweep.clone();
    this.sweepTex.needsUpdate = true;
    this.sweepMat = basic(this.sweepTex, true);
    this.sweepMat.color.setScalar(1.5);
    this.sweep = new Mesh(p.plane, this.sweepMat);
    this.sweep.scale.set(((TRACK.w - 6) / CARD_W) * w, ((TRACK.h - 5) / CARD_H) * h, 1);
    this.sweep.position.set(X(TRACK.x + TRACK.w / 2, w), Y(TRACK.y + TRACK.h / 2, h), 0.0008);
    this.group.add(this.sweep);

    // the bright dot (shares its material between desks: it never changes)
    const dotMat = basic(p.dot, true);
    dotMat.color.setScalar(1.3);
    this.hop = new Mesh(p.plane, dotMat);
    this.hop.scale.set(((DOTS.r * 2.8) / CARD_W) * w, ((DOTS.r * 2.8) / CARD_H) * h, 1);
    this.hop.position.set(X(DOTS.xs[1], w), Y(DOTS.y, h), 0.0008);
    this.group.add(this.hop);

    this.moonMat = basic(p.moon, true);
    this.moon = new Mesh(p.plane, this.moonMat);
    this.moon.scale.set((26 / CARD_W) * w, (26 / CARD_H) * h, 1);
    this.moon.position.z = 0.0008;
    this.group.add(this.moon);

    this.hideParts();
  }

  get current(): CueScreen {
    return this.screen;
  }

  /** show a state's card ('none' hides everything: the plain back of the monitor) */
  setScreen(screen: CueScreen): void {
    if (screen === this.screen) return;
    this.screen = screen;
    this.group.visible = screen !== 'none';
    this.hideParts();
    if (screen === 'none') return;
    this.cardMat.map = cardTexture(screen);
    this.cardMat.needsUpdate = true;
    this.cardMat.color.setScalar(cardGain(screen, 0, true));
    this.scroll.visible = screen === 'code';
    this.sweep.visible = screen === 'terminal';
    this.hop.visible = screen === 'thinking';
    this.moon.visible = screen === 'sleep';
    this.moonMat.color.setScalar(0.62);
    this.place(0, 'still');
  }

  private hideParts(): void {
    this.scroll.visible = false;
    this.sweep.visible = false;
    this.hop.visible = false;
    this.moon.visible = false;
  }

  // `t` is the scene clock (seconds). Cheap: a few numbers on the visible card only.
  update(t: number, level: CueMotionLevel): void {
    if (this.screen === 'none' || !this.group.visible) return;
    if (this.screen === 'prompt') {
      // the one card that breathes (it stays still under reduced motion)
      this.cardMat.color.setScalar(cardGain('prompt', t, level === 'still'));
      return;
    }
    if (level === 'full') this.place(t, level);
  }

  private place(t: number, level: CueMotionLevel): void {
    const moving = level === 'full';
    const at = t + this.phase;
    if (this.screen === 'code') {
      this.scrollTex.offset.y = moving ? -(at * SCROLL_PER_S) % 1 : 0;
    }
    if (this.screen === 'terminal') {
      // still: the block rests in the middle of the track, a mark of activity and not a share of
      // anything
      this.sweepTex.offset.x = moving ? -sweep01(at) : -0.18;
    }
    if (this.screen === 'thinking') {
      this.hop.visible = moving;
      if (moving) this.hop.position.x = X(DOTS.xs[dotLit(at)] ?? DOTS.xs[1], this.w);
    }
    if (this.moon.visible) {
      const rx = this.w / 2 - this.h * 0.2;
      const ry = this.h / 2 - this.h * 0.24;
      this.moon.position.x = moving ? triangle(at * 0.05) * rx : rx * 0.55;
      this.moon.position.y = moving ? triangle(at * 0.07 + 0.3) * ry : ry * 0.3;
    }
  }

  snapshot(): {
    screen: CueScreen;
    scroll: number;
    sweep: number;
    hop: number;
    moon: number;
    gain: number;
  } {
    return {
      screen: this.screen,
      scroll: this.scrollTex.offset.y,
      sweep: this.sweepTex.offset.x,
      hop: this.hop.visible ? this.hop.position.x : Number.NaN,
      moon: this.moon.position.x,
      gain: this.cardMat.color.r,
    };
  }

  dispose(): void {
    this.group.removeFromParent();
    this.cardMat.dispose();
    this.scrollMat.dispose();
    this.sweepMat.dispose();
    this.moonMat.dispose();
    (this.hop.material as MeshBasicMaterial).dispose();
    this.scrollTex.dispose();
    this.sweepTex.dispose();
  }
}
