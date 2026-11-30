// A batch of instanced sprites for the backdrop's screen pass

import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
  type IUniform,
  type Texture,
} from 'three';
import { neutralPrecompensate } from '../style/lighting';
import { SPRITE_FRAG, SPRITE_VERT } from './shaders';
import type { Tile } from './sprites';

const QUAD_POSITIONS = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
const QUAD_INDEX = [0, 1, 2, 0, 2, 3];

export class SpriteBatch {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly rect: Float32Array;
  private readonly misc: Float32Array;
  private readonly uv: Float32Array;
  private readonly tint: Float32Array;
  private readonly anim: Float32Array;
  private readonly attrs: InstancedBufferAttribute[] = [];
  count = 0;

  constructor(
    material: ShaderMaterial,
    readonly capacity: number,
    order: number,
  ) {
    this.geometry.setAttribute('position', new Float32BufferAttribute(QUAD_POSITIONS, 3));
    this.geometry.setIndex(QUAD_INDEX);
    const make = (name: string) => {
      const array = new Float32Array(capacity * 4);
      const attr = new InstancedBufferAttribute(array, 4);
      attr.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, attr);
      this.attrs.push(attr);
      return array;
    };
    this.rect = make('aRect');
    this.misc = make('aMisc');
    this.uv = make('aUv');
    this.tint = make('aTint');
    this.anim = make('aAnim');
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  begin(): void {
    this.count = 0;
  }

  push(
    cx: number,
    cy: number,
    w: number,
    h: number,
    rot: number,
    par: number,
    mode: number,
    tile: Tile,
    r: number,
    g: number,
    b: number,
    a: number,
    twAmp = 0,
    twPeriod = 1,
    twPhase = 0,
  ): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++ * 4;
    this.rect[i] = cx;
    this.rect[i + 1] = cy;
    this.rect[i + 2] = w;
    this.rect[i + 3] = h;
    this.misc[i] = rot;
    this.misc[i + 1] = par;
    this.misc[i + 2] = 0;
    this.misc[i + 3] = mode;
    this.uv[i] = tile.u0;
    this.uv[i + 1] = tile.vTop;
    this.uv[i + 2] = tile.u1;
    this.uv[i + 3] = tile.vBottom;
    this.tint[i] = r;
    this.tint[i + 1] = g;
    this.tint[i + 2] = b;
    this.tint[i + 3] = a;
    this.anim[i] = twAmp;
    this.anim[i + 1] = twPeriod;
    this.anim[i + 2] = twPhase;
    return true;
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const attr of this.attrs) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * 4);
      attr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geometry.dispose();
  }
}


export function setColor(target: Color, hex: string, compensate: boolean): void {
  target.set(hex);
  if (compensate) target.copy(neutralPrecompensate(target));
}

export interface SpriteUniforms {
  uAtlas: IUniform;
  uRes: IUniform<Vector2>;
  uPan: IUniform<Vector2>;
  uZoom: IUniform<number>;
  uTime: IUniform<number>;
  uCompensate: IUniform<number>;
  [key: string]: IUniform;
}

export function spriteMaterial(
  atlas: Texture | null,
  fragment: string = SPRITE_FRAG,
  extra: Record<string, IUniform> = {},
): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: SPRITE_VERT,
    fragmentShader: fragment,
    uniforms: {
      uAtlas: { value: atlas },
      uRes: { value: new Vector2(1, 1) },
      uPan: { value: new Vector2() },
      uZoom: { value: 1 },
      uTime: { value: 0 },
      uCompensate: { value: 0 },
      ...extra,
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
  });
}
