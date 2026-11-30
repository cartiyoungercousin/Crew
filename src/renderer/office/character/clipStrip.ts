// Filmstrips of animation refs on roster characters (development tool for the animation-depth pass)

import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { AnimationPlayer } from './animationPlayer';
import { FidgetScheduler, mulberry32 } from './fidget';
import type { CharacterAnimator } from './animator';
import { measureRig } from './rigMetrics';
import type { CharacterRegistry } from './registry';

export interface StripOptions {
  frames?: number;
  width?: number;
  /** Yaw of the character in degrees (0 = facing the camera) */
  yaw?: number;
  seated?: boolean;
  // Seconds to run before the first frame (settle the idle).
  warmup?: number;
  variant?: number;
  drive?: (player: CharacterAnimator, t: number) => void;
}

export interface StripRequest {
  ref: string;
  seconds: number;
}

export async function renderStrips(
  registry: CharacterRegistry,
  id: string,
  requests: readonly StripRequest[],
  options: StripOptions = {},
): Promise<(string | null)[]> {
  const frames = options.frames ?? 8;
  const width = options.width ?? 150;
  const height = Math.round((width * 4) / 3);
  const gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setSize(width, height, false);
  gl.setClearColor(0xf1ece2, 1);
  const out: (string | null)[] = [];
  try {
    await registry.loadRoster?.();
    await registry.clips.load();
    const loaded = await registry.loadRig(id, {
      maxTextureSize: 1024,
      detailTextureSize: 1024,
      ...(options.variant ? { variant: options.variant } : {}),
    });
    if (!loaded) return requests.map(() => null);
    const rig = loaded.rig;
    try {
      const scene = new Scene();
      scene.add(new HemisphereLight(0xfff4e0, 0x8a7a6a, 1.25), new AmbientLight(0xffffff, 0.45));
      const sun = new DirectionalLight(0xffffff, 1.35);
      sun.position.set(3, 5, 4);
      scene.add(sun, rig.root);
      const h = rig.height;
      const camera = new PerspectiveCamera(26, width / height, 0.05, 40);
      const dist = Math.max(
        (h * 1.3) / (2 * Math.tan((26 / 2) * (Math.PI / 180))),
        (h * 1.4) / 0.9,
      );
      const mid = h * 0.5;
      camera.position.set(0, mid + h * 0.1, dist);
      camera.lookAt(0, mid, 0);
      rig.root.rotation.y = ((options.yaw ?? 0) * Math.PI) / 180;
      const metrics = measureRig(rig);
      for (const request of requests) {
        const player: CharacterAnimator = rig.createAnimator?.() ?? new AnimationPlayer(rig);
        player.params.sitDrop = metrics.sitDrop;
        player.params.seated = options.seated === true;
        player.layers.seat.weight = options.seated ? 1 : 0;
        const clips = !rig.createAnimator ? registry.clips.forRig(rig) : null;
        player.setClipResolver(clips ? (name) => clips.clip(name) : null);
        const step = 1 / 30;
        // settle the hair and the pose in an idle first
        player.play(
          rig.createAnimator
            ? 'clip:Idle'
            : options.seated
              ? 'clip:Sitting_Idle_Loop'
              : 'clip:Idle_Loop',
          0,
          0,
        );
        for (let i = 0; i < 30; i++) {
          player.update(step);
          rig.update(step);
        }
        player.play(request.ref, 0, 0.1);
        const canvas = document.createElement('canvas');
        canvas.width = width * frames;
        canvas.height = height;
        const ctx = canvas.getContext('2d')!;
        let t = -(options.warmup ?? step);
        for (let f = 0; f < frames; f++) {
          const target = (request.seconds * f) / Math.max(1, frames - 1);
          while (t < target - 1e-6) {
            options.drive?.(player, t);
            player.update(step);
            rig.update(step);
            t += step;
          }
          rig.root.updateMatrixWorld(true);
          gl.render(scene, camera);
          ctx.drawImage(gl.domElement, f * width, 0);
          ctx.fillStyle = '#5a4636';
          ctx.font = '11px sans-serif';
          ctx.fillText(`${Math.max(0, t).toFixed(1)}s`, f * width + 5, 13);
        }
        out.push(canvas.toDataURL('image/png'));
      }
    } finally {
      rig.dispose();
    }
  } finally {
    gl.dispose();
  }
  return out;
}

export interface PeakOptions {
  seated?: boolean;
  width?: number;
  yaw?: number;
  seconds?: number;
  max?: number;
  seed?: number;
  // The idle to play underneath (default: the standing or seated idle clip).
  ref?: string;
}

export async function renderFidgetPeaks(
  registry: CharacterRegistry,
  id: string,
  options: PeakOptions = {},
): Promise<{ url: string | null; kinds: string[] }> {
  const width = options.width ?? 190;
  const height = Math.round((width * 4) / 3);
  const seated = options.seated === true;
  const gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setSize(width, height, false);
  gl.setClearColor(0xf1ece2, 1);
  const step = 1 / 30;
  try {
    await registry.loadRoster?.();
    await registry.clips.load();
    const prepare = async () => {
      const loaded = await registry.loadRig(id, { maxTextureSize: 1024, detailTextureSize: 1024 });
      if (!loaded) return null;
      const rig = loaded.rig;
      const animal = !!rig.createAnimator;
      const player: CharacterAnimator & { fidgetScheduler: FidgetScheduler } = (
        animal ? rig.createAnimator!() : new AnimationPlayer(rig, mulberry32(options.seed ?? 7))
      ) as never;
      player.params.sitDrop = measureRig(rig).sitDrop;
      player.params.seated = seated;
      player.layers.seat.weight = seated ? 1 : 0;
      const clips = !animal ? registry.clips.forRig(rig) : null;
      player.setClipResolver(clips ? (name) => clips.clip(name) : null);
      player.play(
        options.ref ??
          (animal
            ? seated
              ? 'proc:animal.sit'
              : 'proc:animal.stand'
            : seated
              ? 'clip:Sitting_Idle_Loop'
              : 'clip:Idle_Loop'),
        0,
        0,
      );
      player.fidgetScheduler.keepLog = true;
      const scene = new Scene();
      scene.add(new HemisphereLight(0xfff4e0, 0x8a7a6a, 1.25), new AmbientLight(0xffffff, 0.45));
      const sun = new DirectionalLight(0xffffff, 1.35);
      sun.position.set(3, 5, 4);
      scene.add(sun, rig.root);
      const h = rig.height;
      const camera = new PerspectiveCamera(26, width / height, 0.05, 40);
      const dist = Math.max(
        (h * 1.3) / (2 * Math.tan((26 / 2) * (Math.PI / 180))),
        (h * 1.4) / 0.9,
      );
      camera.position.set(0, h * 0.6, dist * (rig.createAnimator ? 2.4 : 1));
      camera.lookAt(0, h * 0.5, 0);
      rig.root.rotation.y = ((options.yaw ?? 0) * Math.PI) / 180;
      return { rig, player, scene, camera, animal };
    };
    // pass 1: find the moments
    const first = await prepare();
    if (!first) return { url: null, kinds: [] };
    const moments: { kind: string; at: number }[] = [];
    const seen = new Set<string>();
    first.player.layers.fidget = 1;
    const total = options.seconds ?? 90;
    for (let i = 0; i < total / step && moments.length < (options.max ?? 6); i++) {
      first.player.update(step);
      first.rig.update(step);
      for (const e of first.player.fidgetScheduler.log) {
        if (!seen.has(e.kind) && first.player.fidgetScheduler.time >= e.at + e.length / 2) {
          seen.add(e.kind);
          moments.push({ kind: e.kind, at: e.at + e.length / 2 });
        }
      }
    }
    first.rig.dispose();
    moments.sort((a, b) => a.at - b.at);
    // pass 2 and 3: the same idle, layer on and layer off, drawn at those moments
    const rows: HTMLCanvasElement[] = [];
    const runs = first.animal ? [1] : [1, 0];
    for (const weight of runs) {
      const run = await prepare();
      if (!run) continue;
      const canvas = document.createElement('canvas');
      canvas.width = width * moments.length;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      let drawn = 0;
      for (let i = 0; drawn < moments.length && i < (total + 5) / step; i++) {
        run.player.layers.fidget = weight;
        run.player.update(step);
        run.rig.update(step);
        const target = moments[drawn]!;
        // the scheduler counts time from the first step at weight 1
        if ((i + 1) * step >= target.at) {
          run.rig.root.updateMatrixWorld(true);
          gl.render(run.scene, run.camera);
          ctx.drawImage(gl.domElement, drawn * width, 0);
          ctx.fillStyle = '#5a4636';
          ctx.font = 'bold 11px sans-serif';
          ctx.fillText(`${target.kind} ${target.at.toFixed(0)}s`, drawn * width + 5, 13);
          drawn++;
        }
      }
      run.rig.dispose();
      rows.push(canvas);
    }
    const out = document.createElement('canvas');
    out.width = Math.max(...rows.map((r) => r.width));
    out.height = rows.length * (height + 16);
    const octx = out.getContext('2d')!;
    octx.fillStyle = '#f1ece2';
    octx.fillRect(0, 0, out.width, out.height);
    rows.forEach((row, i) => {
      octx.fillStyle = '#5a4636';
      octx.font = 'bold 12px sans-serif';
      octx.fillText(
        `${id}${seated ? ' (seated)' : ''}: ${i === 0 ? 'fidget layer ON' : 'the same idle, layer OFF'}`,
        6,
        i * (height + 16) + 12,
      );
      octx.drawImage(row, 0, i * (height + 16) + 16);
    });
    return { url: out.toDataURL('image/png'), kinds: moments.map((m) => m.kind) };
  } finally {
    gl.dispose();
  }
}

export async function benchFidget(
  registry: CharacterRegistry,
  id: string,
  actors = 12,
  frames = 3000,
): Promise<{ off: number; on: number; added: number; actors: number }> {
  await registry.loadRoster?.();
  await registry.clips.load();
  const loaded = await registry.loadRig(id, { maxTextureSize: 256, detailTextureSize: 256 });
  if (!loaded) throw new Error('no rig');
  const rig = loaded.rig;
  const clips = registry.clips.forRig(rig);
  const players = Array.from({ length: actors }, (_, i) => {
    const p = new AnimationPlayer(rig, mulberry32(100 + i));
    p.setClipResolver((name) => clips.clip(name));
    p.params.sitDrop = measureRig(rig).sitDrop;
    p.params.seated = true;
    p.layers.seat.weight = 1;
    p.play('clip:Sitting_Idle_Loop', 0, 0);
    return p;
  });
  const run = (weight: number): number => {
    for (const p of players) p.layers.fidget = weight;
    const start = performance.now();
    for (let f = 0; f < frames; f++) for (const p of players) p.update(1 / 30);
    return (performance.now() - start) / frames;
  };
  run(0); // warm up the clip bake and the JIT
  run(1);
  const off = Math.min(run(0), run(0));
  const on = Math.min(run(1), run(1));
  rig.dispose();
  return { off, on, added: on - off, actors };
}

export async function stackStrips(
  urls: readonly (string | null)[],
  labels: readonly string[],
): Promise<string> {
  const images = await Promise.all(
    urls.map(
      (url) =>
        new Promise<HTMLImageElement | null>((resolve) => {
          if (!url) return resolve(null);
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = url;
        }),
    ),
  );
  const width = Math.max(...images.map((i) => i?.width ?? 0));
  const caption = 16;
  const rows = images.reduce((sum, i) => sum + (i ? i.height + caption : 0), 0);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f1ece2';
  ctx.fillRect(0, 0, width, rows);
  let y = 0;
  images.forEach((img, i) => {
    if (!img) return;
    ctx.fillStyle = '#5a4636';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(labels[i] ?? '', 6, y + 12);
    ctx.drawImage(img, 0, y + caption);
    y += img.height + caption;
  });
  return canvas.toDataURL('image/png');
}
