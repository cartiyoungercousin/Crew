// The camera tool's snapshot (Crew House)

import type { WebGLRenderer } from 'three';

export const SNAPSHOT_WIDTH = 480;

export function snapshotView(renderer: WebGLRenderer, render: () => void): string | null {
  try {
    render();
    const src = renderer.domElement;
    const w = SNAPSHOT_WIDTH;
    const h = Math.max(1, Math.round((w * src.height) / Math.max(1, src.width)));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    const url = c.toDataURL('image/jpeg', 0.72);
    return url.startsWith('data:image/jpeg') ? url : null;
  } catch {
    return null;
  }
}
