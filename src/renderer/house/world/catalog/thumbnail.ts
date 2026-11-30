import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  Group,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { addOutline, PROP_OUTLINE } from '../../../office/scene/style/outline';
import { buildProcedural } from './registry';

export function renderThumbnail(
  renderer: WebGLRenderer,
  defId: string,
  variant: string | null = null,
  size = 256,
): string | null {
  const model = buildProcedural(defId, variant, true);
  if (!model) return null;
  const scene = new Scene();
  scene.add(new AmbientLight(new Color('#FFF4E6'), 1.6));
  const sun = new DirectionalLight(new Color('#FFFFFF'), 2.2);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const holder = new Group();
  holder.add(model);
  holder.rotation.y = -Math.PI / 4;
  scene.add(holder);
  model.traverse((o) => {
    const m = o as unknown as {
      isMesh?: boolean;
      geometry?: { attributes?: { position?: { count: number } } };
    };
    if (m.isMesh && (m.geometry?.attributes?.position?.count ?? 0) > 60)
      addOutline(o, PROP_OUTLINE * 1.2);
  });
  holder.updateMatrixWorld(true);
  const box = new Box3().setFromObject(holder);
  const c = box.getCenter(new Vector3());
  const sz = box.getSize(new Vector3());
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  const dir = new Vector3(0, Math.sin(0.55), Math.cos(0.55)).normalize();
  cam.position.copy(c).addScaledVector(dir, 20);
  cam.lookAt(c);
  cam.updateMatrixWorld(true);
  // fit: project the box corners into the camera and frame them with a margin
  let maxX = 0;
  let maxY = 0;
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        const v = new Vector3(x, y, z).applyMatrix4(cam.matrixWorldInverse);
        maxX = Math.max(maxX, Math.abs(v.x));
        maxY = Math.max(maxY, Math.abs(v.y));
      }
  const half = Math.max(maxX, maxY, Math.max(sz.x, sz.y, sz.z) * 0.2) * 1.12;
  cam.left = -half;
  cam.right = half;
  cam.top = half;
  cam.bottom = -half;
  cam.updateProjectionMatrix();
  const px = size * 2;
  const target = new WebGLRenderTarget(px, px, { samples: 4 });
  target.texture.colorSpace = SRGBColorSpace;
  const prevTarget = renderer.getRenderTarget();
  const prevColor = new Color();
  renderer.getClearColor(prevColor);
  const prevAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, true);
  renderer.render(scene, cam);
  const buf = new Uint8Array(px * px * 4);
  renderer.readRenderTargetPixels(target, 0, 0, px, px, buf);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  target.dispose();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(px, px);
  // the render target is bottom-up: flip the rows
  for (let y = 0; y < px; y++)
    img.data.set(buf.subarray((px - 1 - y) * px * 4, (px - y) * px * 4), y * px * 4);
  g.putImageData(img, 0, 0);
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const og = out.getContext('2d');
  if (!og) return null;
  og.imageSmoothingQuality = 'high';
  og.drawImage(canvas, 0, 0, size, size);
  model.traverse((o) => {
    const m = o as unknown as { isMesh?: boolean; geometry?: { dispose(): void } };
    if (m.isMesh) m.geometry?.dispose();
  });
  return out.toDataURL('image/webp', 0.9);
}
