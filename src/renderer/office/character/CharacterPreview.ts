import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { AnimationPlayer } from './animationPlayer';
import type { CharacterAnimator } from './animator';
import { faceFor } from './expressions';
import type { CharacterRegistry } from './registry';
import { measureRig } from './rigMetrics';

const CARD_W = 168;
const CARD_H = 220;
// Drawn at twice the card's size whatever the screen's pixel ratio, so a card is sharp on every
// display
const SCALE = 2;
const ANIMAL_POSE = 'proc:animal.stand';
const PERSON_POSE = 'clip:Idle_Loop';
const SETTLE_STEPS = 45;
const SETTLE_DT = 1 / 30;

export class PreviewRenderer {
  private renderer: WebGLRenderer | null = null;
  private readonly camera = new PerspectiveCamera(26, CARD_W / CARD_H, 0.1, 20);
  private generation = 0;

  constructor(private readonly registry: CharacterRegistry) {}

  private ensureRenderer(): WebGLRenderer {
    if (!this.renderer) {
      const renderer = new WebGLRenderer({
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(SCALE);
      renderer.setSize(CARD_W, CARD_H, false);
      renderer.setClearColor(0x000000, 0);
      this.renderer = renderer;
    }
    return this.renderer;
  }

  async draw(
    canvas: HTMLCanvasElement,
    characterId: string,
    isCurrent: () => boolean = () => true,
  ): Promise<boolean> {
    canvas.width = CARD_W * SCALE;
    canvas.height = CARD_H * SCALE;
    const generation = this.generation;
    const loaded = await this.registry.loadRig(characterId, {
      maxTextureSize: 512,
      detailTextureSize: 512,
    });
    if (!loaded) return false;
    const rig = loaded.rig;
    // A person's idle is a recorded clip: the library must be in (an animal plays the clip of its
    // own file)
    if (!rig.createAnimator) await this.registry.clips.load();
    if (generation !== this.generation || !isCurrent()) {
      rig.dispose();
      return false;
    }
    try {
      const scene = new Scene();
      scene.add(new HemisphereLight(0xfff4e0, 0x8a7a6a, 1.25), new AmbientLight(0xffffff, 0.45));
      const sun = new DirectionalLight(0xffffff, 1.35);
      sun.position.set(3, 5, 4);
      scene.add(sun, rig.root);

      // A calm standing pose, run for a moment so the hair and the breathing settle
      rig.setSpringsActive?.(true);
      const animator: CharacterAnimator = rig.createAnimator?.() ?? new AnimationPlayer(rig);
      const metrics = measureRig(rig);
      animator.params.sitDrop = metrics.sitDrop;
      animator.params.seated = false;
      const clips = !rig.createAnimator ? this.registry.clips.forRig(rig) : null;
      animator.setClipResolver(clips ? (name) => clips.clip(name) : null);
      animator.play(rig.createAnimator ? ANIMAL_POSE : PERSON_POSE, 0, 0);
      for (let i = 0; i < SETTLE_STEPS; i++) {
        animator.update(SETTLE_DT);
        rig.update(SETTLE_DT);
      }
      rig.setFace?.(faceFor('idle'));
      rig.update(SETTLE_DT);
      rig.root.updateMatrixWorld(true);

      const k = Math.min(1, Math.max(0.3, rig.height / 1.4375));
      const room = rig.createAnimator ? 1.3 : 1;
      const y = 0.66 * k + (k < 1 ? 0.02 : 0);
      const dist = 3.6 * k * room;
      this.camera.position.set(0, y + 0.29 * (dist / 3.6), dist);
      this.camera.lookAt(0, y, 0);

      const renderer = this.ensureRenderer();
      renderer.render(scene, this.camera);
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
      return true;
    } finally {
      rig.dispose();
    }
  }

  dispose(): void {
    this.generation++;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
  }
}
