// What the user holds never blooms (Crew House)

import type { Material, Object3D } from 'three';

// Just under the bloom threshold (postFx BLOOM.threshold, 1.05).
export const HELD_CAP = 0.97;

const MARK = 'heldCapped';

export function capHeldBright(root: Object3D): void {
  root.traverse((o) => {
    const m = (o as { material?: Material | Material[] }).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (mat.userData[MARK]) continue;
      mat.userData[MARK] = true;
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (shader, renderer) => {
        prev?.call(mat, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>\n  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(${HELD_CAP.toFixed(2)}));`,
        );
      };
      const key = mat.customProgramCacheKey.bind(mat);
      mat.customProgramCacheKey = () => `${key()}|held`;
      mat.needsUpdate = true;
    }
  });
}
