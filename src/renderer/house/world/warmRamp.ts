// the house's warm toon ramp (Crew House housefx)

import { ShaderChunk, type MeshToonMaterial, type WebGLProgramParametersWithUniforms } from 'three';

const SAMPLE = 'return vec3( texture2D( gradientMap, coord ).r );';

// The patched chunk: the lifted, tinted ramp. Exported for the test.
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
    patched ??= warmChunk();
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <gradientmap_pars_fragment>',
      patched,
    );
  };
  material.customProgramCacheKey = () => 'houseWarmRamp';
  return material;
}
