import type { Material, Mesh, Object3D, Texture } from 'three';

function freeTextures(material: Material): void {
  for (const value of Object.values(material)) {
    if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
  }
  const uniforms = (material as Material & { uniforms?: Record<string, { value: unknown }> })
    .uniforms;
  if (uniforms) {
    for (const uniform of Object.values(uniforms)) {
      const value = uniform.value as Texture | null;
      if (value?.isTexture) value.dispose();
    }
  }
}

export function disposeKeepingPrograms(root: Object3D): void {
  root.traverse((object) => {
    const mesh = object as Mesh & { skeleton?: { dispose(): void } };
    mesh.geometry?.dispose();
    mesh.skeleton?.dispose();
    const material = mesh.material as Material | Material[] | undefined;
    if (!material) return;
    if (Array.isArray(material)) material.forEach(freeTextures);
    else freeTextures(material);
  });
}
