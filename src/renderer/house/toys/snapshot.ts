// The camera tool's raw frame (Crew House)

import type { WebGLRenderer } from 'three';

export const RAW_WIDTH = 1600;

export function snapshotView(
  renderer: WebGLRenderer,
  render: () => void,
): HTMLCanvasElement | null {
  try {
    render();
    const src = renderer.domElement;
    const w = Math.max(1, Math.min(RAW_WIDTH, src.width));
    const h = Math.max(1, Math.round((w * src.height) / Math.max(1, src.width)));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    return c;
  } catch {
    return null;
  }
}
