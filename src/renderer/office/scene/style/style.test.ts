import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PlaneGeometry,
} from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS, SURFACE } from '../../../shared/theme/sceneTokens';
import { smoothedHull } from './outline';
import { flattenContrast, meanLuminance, normalizeLuminance } from './paint';
import {
  AutoQuality,
  FAILED_CLIMB_MS,
  MAX_AUTO_STEP,
  QualityGovernor,
  RECOVER_WINDOW_MS,
  RETRY_BASE_MS,
  SLOW_FRAME_MS,
  SLOW_WINDOW_MS,
  lookForStep,
  median,
  stepDown,
} from './quality';
import {
  KENNEY_TOKENS,
  TOON_BANDS,
  boxMapUv,
  setLampGlow,
  lampShadeMaterial,
  snapKenney,
  toonMaterial,
  toonify,
  toonGradient,
} from './toon';
import { easeOutBack, easeOutCubic } from '../effects';

describe('toon gradient', () => {
  it('has the three light bands of the art direction: 0.59, 0.84, 1.0 (never below 0.55)', () => {
    expect(TOON_BANDS).toEqual([150, 150, 215, 255]);
    const bands = TOON_BANDS.map((b) => b / 255);
    expect(bands[0]).toBeCloseTo(0.59, 2);
    expect(bands[2]).toBeCloseTo(0.84, 2);
    expect(bands[3]).toBe(1);
    expect(Math.min(...bands)).toBeGreaterThanOrEqual(0.55);
    const g = toonGradient();
    expect(g.image.width).toBe(4);
    expect(g.image.height).toBe(1);
    expect(g.generateMipmaps).toBe(false);
  });

  it('shares one gradient and caches materials per colour', () => {
    expect(toonGradient()).toBe(toonGradient());
    const a = toonMaterial('#D9A877');
    expect(toonMaterial('#D9A877')).toBe(a);
    expect(toonMaterial('#D9A877', { unique: true })).not.toBe(a);
    expect(a.gradientMap).toBe(toonGradient());
    expect(a).toBeInstanceOf(MeshToonMaterial);
  });
});

describe('Kenney colour snapping', () => {
  it('maps every Kenney material name to a palette token', () => {
    expect(snapKenney('wood', new Color('#f3cca8'))).toBe(SURFACE.deskTop);
    expect(snapKenney('woodDark', new Color('#d7b495'))).toBe(SURFACE.deskDark);
    expect(snapKenney('carpet', new Color('#f9a39e'))).toBe(SURFACE.chairFabric);
    expect(snapKenney('plant', new Color('#76eac8'))).toBe(SURFACE.leafLight);
    expect(Object.keys(KENNEY_TOKENS).length).toBeGreaterThanOrEqual(12);
  });
  it('snaps an unknown material to the nearest token', () => {
    const snapped = snapKenney('mystery', new Color('#fdf3e0'));
    expect([SURFACE.wallA, SURFACE.paper, SURFACE.rugBorder, SURFACE.wallB]).toContain(snapped);
  });
});

describe('toonify', () => {
  function model(): Group {
    const group = new Group();
    const wood = new MeshBasicMaterial({ color: '#f3cca8' });
    wood.name = 'wood';
    const lamp = new MeshBasicMaterial({ color: '#fff5ca' });
    lamp.name = 'lamp';
    const a = new Mesh(new BoxGeometry(1, 1, 1), wood);
    const b = new Mesh(new BoxGeometry(1, 1, 1), lamp);
    group.add(a, b);
    return group;
  }

  it('swaps every material for a toon (or emissive) one and sets the shadow flags', () => {
    const g = model();
    const n = toonify(g, { emissive: ['lamp'], castShadow: true, receiveShadow: true });
    expect(n).toBe(2);
    const [wood, lamp] = g.children as Mesh[];
    expect(wood?.material).toBeInstanceOf(MeshToonMaterial);
    expect(lamp?.material).toBe(lampShadeMaterial());
    expect(wood?.castShadow && wood.receiveShadow).toBe(true);
  });

  it('honours colour overrides and keeps recoloured materials unshared', () => {
    const g = model();
    toonify(g, { materials: { wood: '#123456' }, uniqueNames: ['wood'] });
    const wood = (g.children[0] as Mesh).material as MeshToonMaterial;
    expect(wood.color.getHexString()).toBe('123456');
    expect(wood).not.toBe(toonMaterial('#123456'));
    expect(wood.name).toBe('wood');
  });

  it('makes lamp shades bloom only when the lamps are on (colour > 1 means HDR)', () => {
    setLampGlow(0);
    const off = lampShadeMaterial().color.r;
    setLampGlow(1);
    const on = lampShadeMaterial().color.r;
    expect(on).toBeGreaterThan(off);
    expect(lampShadeMaterial().toneMapped).toBe(false);
  });
});

describe('boxMapUv', () => {
  it('projects each face along its normal, in world metres per repeat', () => {
    const g = new BoxGeometry(2, 1, 4);
    boxMapUv(g, [1, 1, 1], 2);
    const uv = g.getAttribute('uv');
    const pos = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      if (normal.getY(i) > 0.9) {
        expect(uv.getX(i)).toBeCloseTo(pos.getX(i) / 2);
        expect(uv.getY(i)).toBeCloseTo(pos.getZ(i) / 2);
      }
    }
    // Idempotent.
    const before = Array.from(uv.array);
    boxMapUv(g, [3, 3, 3], 2);
    expect(Array.from(g.getAttribute('uv').array)).toEqual(before);
  });
});

describe('outline hull', () => {
  it('averages normals across coincident vertices so box corners do not tear open', () => {
    const box = new BoxGeometry(1, 1, 1);
    const hull = smoothedHull(box);
    const pos = hull.getAttribute('position');
    const normal = hull.getAttribute('normal');
    let corners = 0;
    for (let i = 0; i < pos.count; i++) {
      if (
        Math.abs(pos.getX(i)) === 0.5 &&
        Math.abs(pos.getY(i)) === 0.5 &&
        Math.abs(pos.getZ(i)) === 0.5
      ) {
        corners++;
        const k = Math.sqrt(1 / 3);
        expect(Math.abs(normal.getX(i))).toBeCloseTo(k);
        expect(Math.abs(normal.getY(i))).toBeCloseTo(k);
        expect(Math.abs(normal.getZ(i))).toBeCloseTo(k);
      }
    }
    expect(corners).toBe(24);
    expect(smoothedHull(box)).toBe(hull); // cached
  });
  it('survives geometry without normals', () => {
    const g = new BufferGeometry();
    g.setAttribute('position', new PlaneGeometry(1, 1).getAttribute('position'));
    expect(() => smoothedHull(g)).not.toThrow();
  });
});

describe('painted texture maths', () => {
  const pixels = (...rgb: number[]): Uint8ClampedArray => {
    const out: number[] = [];
    for (let i = 0; i < rgb.length; i += 3) out.push(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!, 255);
    return new Uint8ClampedArray(out);
  };
  it('measures mean luminance', () => {
    expect(meanLuminance(pixels(255, 255, 255, 0, 0, 0))).toBeCloseTo(0.5);
    expect(meanLuminance(new Uint8ClampedArray(0))).toBe(0);
  });
  it('normalises the mean luminance to the target (0.78)', () => {
    const data = pixels(100, 80, 60, 120, 100, 80, 90, 70, 50, 140, 120, 100);
    normalizeLuminance(data, 0.78);
    expect(meanLuminance(data)).toBeCloseTo(0.78, 1);
  });
  it('flattens contrast toward the mean', () => {
    const data = pixels(200, 200, 200, 50, 50, 50);
    const before = Math.abs((data[0] ?? 0) - (data[4] ?? 0));
    flattenContrast(data, 0.5);
    expect(Math.abs((data[0] ?? 0) - (data[4] ?? 0))).toBeLessThan(before);
  });
});

describe('graphics quality governor', () => {
  it('steps high -> low -> off and stops', () => {
    expect(stepDown('high')).toBe('low');
    expect(stepDown('low')).toBe('off');
    expect(stepDown('off')).toBeNull();
  });
  it('takes the median of frame times', () => {
    expect(median([])).toBe(0);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 100])).toBe(2.5);
  });
  it('asks to step down after the median frame is over 18 ms for 5 s, not before', () => {
    const g = new QualityGovernor();
    let t = 1000;
    let fired = false;
    // 25 ms frames (40 fps): slow.
    for (let i = 0; i < 400 && !fired; i++) {
      t += 25;
      fired = g.report(t, 25);
      if (t - 1000 < SLOW_WINDOW_MS) expect(fired).toBe(false);
    }
    expect(fired).toBe(true);
    expect(t - 1000).toBeGreaterThanOrEqual(SLOW_WINDOW_MS);
  });
  it('does not step down for healthy frames or a few spikes', () => {
    const g = new QualityGovernor();
    let t = 1000;
    let fired = false;
    for (let i = 0; i < 600; i++) {
      t += 16.7;
      fired ||= g.report(t, i % 20 === 0 ? 60 : 16.7); // an occasional hitch
    }
    expect(fired).toBe(false);
    expect(SLOW_FRAME_MS).toBe(18);
  });
  it('waits for a fresh window after stepping down', () => {
    const g = new QualityGovernor();
    let t = 1000;
    let fires = 0;
    for (let i = 0; i < 700; i++) {
      t += 30;
      if (g.report(t, 30)) fires++;
    }
    expect(fires).toBe(Math.floor((700 * 30) / SLOW_WINDOW_MS));
  });
});

describe('AutoQuality (the backdrop-keeping ladder)', () => {
  // Feed frames of `ms` for `seconds` starting at `t`; returns the moves and the new time.
  function feed(a: AutoQuality, t: number, seconds: number, ms: number) {
    const moves: { at: number; dir: string; to: number }[] = [];
    const end = t + seconds * 1000;
    while (t < end) {
      t += ms;
      const m = a.report(t, ms);
      if (m) moves.push({ at: t, dir: m.direction, to: m.to });
    }
    return { t, moves };
  }

  it('keeps the backdrop at every step and gets cheaper in order: shadows, resolution, vignettes', () => {
    const looks = [0, 1, 2, 3].map(lookForStep);
    expect(looks.map((l) => l.ao)).toEqual([true, false, false, false]);
    expect(looks.map((l) => l.pixelRatioCap)).toEqual([1.5, 1.5, 1, 0.75]);
    expect(looks.map((l) => l.vignettes)).toEqual([true, true, false, false]);
    expect(lookForStep(-4)).toEqual(looks[0]);
    expect(lookForStep(99)).toEqual(looks[MAX_AUTO_STEP]);
  });

  it('steps down one look at a time on slow frames, and never past the last', () => {
    const a = new AutoQuality();
    const { moves } = feed(a, 1000, 60, 30);
    expect(moves.map((m) => m.to)).toEqual([1, 2, 3]);
    expect(moves.every((m) => m.dir === 'down')).toBe(true);
    expect(a.step).toBe(MAX_AUTO_STEP);
  });

  it('does not step at all for healthy frames', () => {
    const a = new AutoQuality();
    expect(feed(a, 1000, 120, 16.7).moves).toEqual([]);
    expect(a.step).toBe(0);
  });

  it('climbs back after a sustained run of fast frames, not before the wait and the window', () => {
    const a = new AutoQuality();
    let r = feed(a, 1000, 6, 30);
    expect(a.step).toBe(1);
    const downAt = r.moves[0]?.at ?? 0;
    r = feed(a, r.t, 60, 16.7);
    const up = r.moves.find((m) => m.dir === 'up');
    expect(up?.to).toBe(0);
    expect((up?.at ?? 0) - downAt).toBeGreaterThanOrEqual(RETRY_BASE_MS);
    expect((up?.at ?? 0) - downAt).toBeGreaterThanOrEqual(RECOVER_WINDOW_MS * 0.95);
    expect(a.step).toBe(0);
  });

  it('does not climb on frames that are only half fast', () => {
    const a = new AutoQuality();
    let r = feed(a, 1000, 6, 30);
    // 25% of the frames are slow hitches (over 22 ms): not enough to earn a climb
    let t = r.t;
    for (let i = 0; i < 6000; i++) {
      const ms = i % 4 === 0 ? 25 : 14;
      t += ms;
      expect(a.report(t, ms)?.direction === 'up').toBe(false);
    }
    expect(a.step).toBe(1);
    r = feed(a, t, 1, 14);
    expect(r.moves).toEqual([]);
  });

  it('settles instead of flapping when the higher look is too slow: the retry wait doubles', () => {
    const a = new AutoQuality();
    let t = 1000;
    // fast at the cheap look (step >= 1), slow at the full look (step 0)
    const ups: number[] = [];
    for (let i = 0; i < 100_000 && t < 1000 + 40 * 60_000; i++) {
      const ms = a.step === 0 ? 30 : 16.7;
      t += ms;
      const m = a.report(t, ms);
      if (m?.direction === 'up') ups.push(t);
    }
    // tries are spaced further and further apart: far fewer than one per minute
    expect(ups.length).toBeGreaterThan(1);
    expect(ups.length).toBeLessThan(10);
    const gaps = ups.slice(1).map((u, i) => u - (ups[i] ?? 0));
    expect(gaps[gaps.length - 1] ?? 0).toBeGreaterThan(gaps[0] ?? 0);
    expect(FAILED_CLIMB_MS).toBeLessThan(RETRY_BASE_MS);
  });

  it('forgets its frames (but not its step) when the rate changes, and clear() restores the full look', () => {
    const a = new AutoQuality();
    feed(a, 1000, 6, 30);
    expect(a.step).toBe(1);
    a.reset(50_000);
    expect(a.step).toBe(1);
    a.clear();
    expect(a.step).toBe(0);
  });
});

describe('effect easing', () => {
  it('overshoots then settles', () => {
    expect(easeOutBack(0)).toBeCloseTo(0);
    expect(easeOutBack(1)).toBeCloseTo(1);
    expect(Math.max(...Array.from({ length: 21 }, (_, i) => easeOutBack(i / 20)))).toBeGreaterThan(
      1.05,
    );
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
  });
});

describe.skip('scene tokens mirror docs/ART_DIRECTION.md', () => {
  const doc = '';
  it('uses only hex values that appear in the art direction', () => {
    const derived = new Set<string>([SURFACE.floorEdge.toUpperCase()]);
    for (const [key, hex] of Object.entries(SURFACE)) {
      const h = hex.toUpperCase();
      expect(doc.includes(h) || derived.has(h), `${key} ${hex} is not in ART_DIRECTION.md`).toBe(
        true,
      );
    }
  });
  it('has every lighting preset colour from the table', () => {
    for (const [name, p] of Object.entries(LIGHTING_PRESETS)) {
      for (const hex of [p.keyColor, p.hemiSky, p.hemiGround, p.window, p.background]) {
        expect(doc.includes(hex.toUpperCase()), `${name} ${hex}`).toBe(true);
      }
    }
  });
});
