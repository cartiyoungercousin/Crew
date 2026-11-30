// The post-processing chain changes in place

import { OrthographicCamera, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';

// SMAA loads its lookup textures through HTMLImageElement, which the test environment does not have
vi.mock('three/addons/postprocessing/SMAAPass.js', async () => {
  const { Pass } = await import('three/addons/postprocessing/Pass.js');
  class SMAAPass extends Pass {
    size: [number, number] = [0, 0];
    setSize(width: number, height: number): void {
      this.size = [width, height];
    }
    render(): void {}
    dispose(): void {}
  }
  return { SMAAPass };
});

const { PostFx, planPasses } = await import('./postFx');

function fakeRenderer(pixelRatio = 1.5) {
  return {
    getPixelRatio: () => pixelRatio,
    getSize: (v: { set: (x: number, y: number) => unknown }) => v.set(1, 1),
  } as unknown as ConstructorParameters<typeof PostFx>[0];
}

function make(options = {}) {
  const scene = new Scene();
  const ortho = new OrthographicCamera();
  const persp = new PerspectiveCamera();
  const post = new PostFx(fakeRenderer(), scene, ortho, options);
  post.resize(1440, 860);
  return { post, ortho, persp };
}

type Internals = {
  composer: {
    passes: { enabled: boolean; dispose?: () => void }[];
    renderTarget1: { width: number; height: number };
    render: (dt: number) => void;
  } | null;
  passes: {
    render: { camera: unknown };
    gtao: {
      camera: unknown;
      enabled: boolean;
      width: number;
      gtaoMaterial: { defines: Record<string, number>; version: number };
    } | null;
  } | null;
};
const inside = (post: unknown) => post as Internals;

describe('which passes run', () => {
  it('high has everything, low drops AO, off drops the composer unless a lean one is asked for, desk mode never has one', () => {
    const base = { deskMode: false, backdrop: true, leanOff: false };
    expect(planPasses({ ...base, quality: 'high' })).toEqual({
      composer: true,
      backdrop: true,
      ao: true,
      bloom: true,
      grade: true,
      smaa: true,
    });
    expect(planPasses({ ...base, quality: 'low' }).ao).toBe(false);
    expect(planPasses({ ...base, quality: 'low' }).bloom).toBe(true);
    expect(planPasses({ ...base, quality: 'off' }).composer).toBe(false);
    expect(planPasses({ ...base, quality: 'off', leanOff: true })).toEqual({
      composer: true,
      backdrop: true,
      ao: false,
      bloom: false,
      grade: false,
      smaa: true,
    });
    expect(planPasses({ ...base, quality: 'high', deskMode: true, leanOff: true }).composer).toBe(
      false,
    );
    expect(planPasses({ ...base, quality: 'high', backdrop: false }).backdrop).toBe(false);
  });
});

describe('the composer changes in place', () => {
  it('quality steps and the backdrop switch passes on and off without building it again or disposing a pass', () => {
    const { post } = make({ leanOff: true });
    post.setBackdrop(null);
    post.setQuality('high');
    expect(post.builds).toBe(1);
    const disposed = vi.fn();
    for (const pass of inside(post).composer!.passes) pass.dispose = disposed;
    post.setQuality('low');
    expect(post.plan).toMatchObject({ ao: false, bloom: true, grade: true });
    post.setQuality('off');
    expect(post.plan).toMatchObject({
      composer: true,
      ao: false,
      bloom: false,
      grade: false,
      smaa: true,
    });
    expect(post.active).toBe(true);
    post.setQuality('high');
    expect(post.plan).toMatchObject({ ao: true, bloom: true });
    post.setBackdrop({ render: () => undefined } as never);
    expect(post.plan?.backdrop).toBe(true);
    post.setBackdrop(null);
    expect(post.builds).toBe(1);
    expect(disposed).not.toHaveBeenCalled();
  });

  it('the AO pass is kept while off (its programs stay linked) and holds 1 x 1 targets until it is wanted again', () => {
    const { post } = make();
    post.setQuality('high');
    const gtao = inside(post).passes!.gtao!;
    expect(gtao.width).toBe(Math.round((1440 * 1.5) / 2));
    post.setQuality('low');
    expect(inside(post).passes!.gtao).toBe(gtao);
    expect(gtao.enabled).toBe(false);
    expect(gtao.width).toBe(1);
    post.setQuality('high');
    expect(gtao.enabled).toBe(true);
    expect(gtao.width).toBe(1080);
  });

  it('a camera switch points the passes at the new camera; the AO shader follows the projection only while AO runs', () => {
    const { post, ortho, persp } = make();
    post.setQuality('high');
    const passes = inside(post).passes!;
    const gtao = passes.gtao!;
    expect(gtao.gtaoMaterial.defines.PERSPECTIVE_CAMERA).toBe(0);
    post.setCamera(persp);
    expect(passes.render.camera).toBe(persp);
    expect(gtao.camera).toBe(persp);
    expect(gtao.gtaoMaterial.defines.PERSPECTIVE_CAMERA).toBe(1);
    // walking (no AO) and back to the map
    post.setQuality('low');
    post.setCamera(ortho);
    post.setCamera(persp);
    expect(gtao.gtaoMaterial.defines.PERSPECTIVE_CAMERA).toBe(1);
    post.setCamera(ortho);
    post.setQuality('high');
    expect(gtao.gtaoMaterial.defines.PERSPECTIVE_CAMERA).toBe(0);
    expect(post.builds).toBe(1);
  });

  it('without a lean off (the office) off and desk mode drop the composer and coming back builds it once', () => {
    const { post } = make();
    post.setQuality('low');
    expect(post.builds).toBe(1);
    post.setQuality('off');
    expect(post.active).toBe(false);
    expect(post.sceneTarget).toBeNull();
    post.setQuality('low');
    expect(post.builds).toBe(2);
    post.setDeskMode(true);
    expect(post.active).toBe(false);
    post.setDeskMode(false);
    expect(post.builds).toBe(3);
  });
});

describe('a suspended composer', () => {
  it('shrinks its render targets to 1 x 1, draws nothing, and is sized back (not rebuilt) when resumed', () => {
    const { post } = make();
    post.setQuality('high');
    const composer = inside(post).composer!;
    expect(composer.renderTarget1.width).toBe(2160);
    const render = vi.spyOn(composer, 'render').mockImplementation(() => undefined);
    post.setSuspended(true);
    expect(post.isSuspended).toBe(true);
    expect(composer.renderTarget1.width).toBe(1);
    expect(inside(post).passes!.gtao!.width).toBe(1);
    post.render(0.016);
    expect(render).not.toHaveBeenCalled();
    // a resize while suspended is remembered, not applied
    post.resize(1280, 800);
    expect(composer.renderTarget1.width).toBe(1);
    post.setSuspended(false);
    expect(composer.renderTarget1.width).toBe(1920);
    expect(inside(post).passes!.gtao!.width).toBe(960);
    post.render(0.016);
    expect(render).toHaveBeenCalledTimes(1);
    expect(post.builds).toBe(1);
  });

  it('a composer built while suspended starts small', () => {
    const { post } = make();
    post.setSuspended(true);
    post.setQuality('low');
    expect(inside(post).composer!.renderTarget1.width).toBe(1);
  });
});
