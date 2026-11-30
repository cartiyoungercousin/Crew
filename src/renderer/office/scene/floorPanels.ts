// The default floor, laid as parquet panels

import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { hashText, seeded } from './paintKit';

/** Panels along one side of the repeating texture (the texture spans 2.5 m, so a panel is 0.625 m) */
export const PANELS_PER_SIDE = 4;
// Boards in one panel.
export const BOARDS_PER_PANEL = 6;

export interface PanelCell {
  col: number;
  row: number;
  turn: 0 | 1;
  tone: number;
}

export function panelPlan(seed: string, perSide = PANELS_PER_SIDE): PanelCell[] {
  const rand = seeded(hashText(seed));
  const cells: PanelCell[] = [];
  for (let row = 0; row < perSide; row++) {
    for (let col = 0; col < perSide; col++) {
      cells.push({
        col,
        row,
        turn: ((col + row) % 2) as 0 | 1,
        tone: Math.round((rand() * 2 - 1) * 1000) / 1000,
      });
    }
  }
  return cells;
}

export function paintPanels(
  ctx: CanvasRenderingContext2D,
  base: CanvasImageSource,
  size: number,
  plan: readonly PanelCell[],
  perSide = PANELS_PER_SIDE,
): void {
  const cell = size / perSide;
  for (const p of plan) {
    const x = p.col * cell;
    const y = p.row * cell;
    const cx = x + cell / 2;
    const cy = y + cell / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cell, cell);
    ctx.clip();
    // the painting, turned about the panel's centre when this panel runs the other way
    ctx.translate(cx, cy);
    if (p.turn === 1) ctx.rotate(Math.PI / 2);
    ctx.drawImage(base, -cx, -cy, size, size);
    ctx.restore();

    // a lighter or darker panel
    ctx.fillStyle =
      p.tone >= 0 ? `rgba(255,236,200,${0.05 * p.tone})` : `rgba(60,34,12,${-0.07 * p.tone})`;
    ctx.fillRect(x, y, cell, cell);

    // the boards of this panel: their long seams run with the panel, and every other board is a
    // hair lighter
    const board = cell / BOARDS_PER_PANEL;
    for (let b = 0; b < BOARDS_PER_PANEL; b++) {
      if (b % 2 === 0) {
        ctx.fillStyle = 'rgba(255,240,210,0.035)';
        if (p.turn === 0) ctx.fillRect(x, y + b * board, cell, board);
        else ctx.fillRect(x + b * board, y, board, cell);
      }
      if (b === 0) continue;
      ctx.fillStyle = 'rgba(70,40,16,0.16)';
      if (p.turn === 0) ctx.fillRect(x, y + b * board - 0.5, cell, 1);
      else ctx.fillRect(x + b * board - 0.5, y, 1, cell);
    }
  }
  // the seams between panels: a dark line and a light edge beside it, so each panel sits in its
  // frame
  const seam = Math.max(1.5, size / 300);
  for (let i = 0; i < perSide; i++) {
    const at = i * cell;
    ctx.fillStyle = 'rgba(70,40,16,0.30)';
    ctx.fillRect(at - seam / 2, 0, seam, size);
    ctx.fillRect(0, at - seam / 2, size, seam);
    ctx.fillStyle = 'rgba(255,240,210,0.12)';
    ctx.fillRect(at + seam / 2, 0, seam * 0.7, size);
    ctx.fillRect(0, at + seam / 2, size, seam * 0.7);
  }
}

export function makeParquetPanels(base: Texture, seed = 'parquet', size = 512): Texture {
  const image = base.image as CanvasImageSource | undefined;
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const ctx = canvas?.getContext('2d') ?? null;
  if (!image || !canvas || !ctx) {
    const copy = base.clone();
    copy.wrapS = copy.wrapT = RepeatWrapping;
    copy.needsUpdate = true;
    return copy;
  }
  canvas.width = canvas.height = size;
  paintPanels(ctx, image, size, panelPlan(seed));
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}
