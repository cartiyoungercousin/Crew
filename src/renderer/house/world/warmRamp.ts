// the house's warm toon ramp (Crew House housefx)

import { ShaderChunk, type MeshToonMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { TERRAIN_Y } from './moduleIndex';
import {
  GRAIN_FRAGMENT_MAIN,
  GRAIN_FRAGMENT_PARS,
  GRAIN_VERTEX_MAIN,
  GRAIN_VERTEX_PARS,
  grainNoise,
  grainOf,
  lawnFrost,
  frostColorUniform,
} from './surfaceGrain';

const SAMPLE = 'return vec3( texture2D( gradientMap, coord ).r );';

export function warmChunk(chunk: string = ShaderChunk.gradientmap_pars_fragment): string {
  return chunk.replace(
    SAMPLE,
    `float g = texture2D( gradientMap, coord ).r;
		g = 0.06 + g * 0.94;
		return vec3( g ) * mix( vec3( 1.0, 0.9, 0.88 ), vec3( 1.0 ), smoothstep( 0.62, 0.92, g ) );`,
  );
}

let patched: string | null = null;

export function warmRamp<T extends MeshToonMaterial>(material: T): T {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous.call(material, shader, renderer);
    patched ??= warmChunk() + GRAIN_FRAGMENT_PARS(TERRAIN_Y);
    shader.uniforms.uGrain = { value: grainOf(material) };
    shader.uniforms.uGrainNoise = { value: grainNoise() };
    // (shared objects: the season changes every lawn at once, with no program rebuilt)
    shader.uniforms.uLawnFrost = lawnFrost;
    shader.uniforms.uFrostColor = frostColorUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${GRAIN_VERTEX_PARS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>${GRAIN_VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <gradientmap_pars_fragment>', patched)
      .replace('#include <color_fragment>', `#include <color_fragment>${GRAIN_FRAGMENT_MAIN}`);
  };
  material.customProgramCacheKey = () => 'houseWarmRamp';
  return material;
}
