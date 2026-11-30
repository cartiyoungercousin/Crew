import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { degToYaw } from '@shared/home/geometry';
import { BOARD_HEIGHT, BOARD_MOUNT_Y, BOARD_WIDTH, type BoardSpot } from './boardPlacement';
import { clip, fitText, visibleRows, type BoardRow } from './boardRows';

// The canvas the screen is drawn on (the board is 2.2 x 1.32 m: the same 5:3).
export const BOARD_CANVAS = { w: 1400, h: 840 } as const;
const W = BOARD_CANVAS.w;
const H = BOARD_CANVAS.h;
const MARGIN = 44;
const ROW_H = 110;
const ROW_TOP = 106;

export const BOARD_TEXT = {
  title: 54,
  name: 54,
  status: 44,
  where: 40,
  since: 44,
  footer: 36,
  more: 38,
} as const;

const FONT = "'Figtree Variable', Figtree, system-ui, sans-serif";

const PAPER = '#FFF5E3';
const PAPER_NIGHT = '#E9DCC4';
const CARD = '#FFFCF4';
const CARD_NIGHT = '#F3E8D3';
const BORDER = '#E8D7BF';
const INK = '#4A3B32';
const INK_2 = '#7A675A';
const INK_3 = '#A8978A';
const WAITING_TINT = '#FFF0CF';
const WAITING_DEEP = '#8A5700';
const WAITING = '#F5A623';
const ERROR_TINT = '#FCE0E1';
const ERROR_DEEP = '#B02A30';
const DONE_DEEP = '#1D7A4C';
const WORKING_DEEP = '#1D6A8F';

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mixHex(a: string, b: string, t: number): string {
  const k = Math.min(1, Math.max(0, t));
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const ch = (x: number, y: number): string =>
    Math.round(x + (y - x) * k)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`;
}

export function onScreenPx(
  canvasPx: number,
  distanceM: number,
  viewportHeightPx: number,
  fovDeg: number,
  boardWidthM = BOARD_WIDTH,
): number {
  const pxPerMetre = viewportHeightPx / (2 * distanceM * Math.tan((fovDeg * Math.PI) / 360));
  return canvasPx * (boardWidthM / W) * pxPerMetre;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function statusInk(row: BoardRow): string {
  switch (row.status) {
    case 'waiting':
      return WAITING_DEEP;
    case 'error':
      return ERROR_DEEP;
    case 'finished':
      return DONE_DEEP;
    case 'working':
      return WORKING_DEEP;
    case 'idle':
      return INK_2;
  }
}

export function drawBoard(
  canvas: HTMLCanvasElement,
  rows: readonly BoardRow[],
  footer: string,
  tier: string,
  night = 0,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const paper = mixHex(PAPER, PAPER_NIGHT, night);
  const card = mixHex(CARD, CARD_NIGHT, night);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);
  if (night > 0.05) {
    // a soft lamp glow from above
    const glow = ctx.createRadialGradient(W / 2, 0, 40, W / 2, 0, H * 1.1);
    glow.addColorStop(0, `rgba(255,226,170,${(0.28 * night).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(255,226,170,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.textBaseline = 'middle';
  // header
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = `700 ${BOARD_TEXT.title}px ${FONT}`;
  ctx.fillText('Crew board', MARGIN, 52);
  const waiting = rows.filter((r) => r.status === 'waiting').length;
  ctx.textAlign = 'right';
  if (waiting > 0) {
    const label = `${waiting} need${waiting === 1 ? 's' : ''} you`;
    ctx.font = `700 ${BOARD_TEXT.status}px ${FONT}`;
    const w = ctx.measureText(label).width + 44;
    ctx.fillStyle = WAITING_TINT;
    roundRect(ctx, W - MARGIN - w, 22, w, 60, 30);
    ctx.fill();
    ctx.fillStyle = WAITING_DEEP;
    ctx.fillText(label, W - MARGIN - 22, 53);
  } else {
    ctx.fillStyle = INK_3;
    ctx.font = `600 ${BOARD_TEXT.where}px ${FONT}`;
    ctx.fillText(tier, W - MARGIN, 53);
  }
  ctx.fillStyle = BORDER;
  ctx.fillRect(MARGIN, 94, W - MARGIN * 2, 3);
  // rows
  const { shown, more } = visibleRows(rows);
  shown.forEach((row, i) => {
    const y = ROW_TOP + i * ROW_H;
    const away = row.out !== null && row.status === 'idle';
    const tint =
      row.status === 'waiting' ? WAITING_TINT : row.status === 'error' ? ERROR_TINT : card;
    ctx.fillStyle = tint;
    roundRect(ctx, MARGIN - 10, y, W - MARGIN * 2 + 20, ROW_H - 10, 20);
    ctx.fill();
    ctx.lineWidth = row.status === 'waiting' ? 4 : 2;
    ctx.strokeStyle = row.status === 'waiting' ? WAITING : BORDER;
    ctx.stroke();
    // the colour dot, with a ring so a pale colour still reads on cream
    ctx.globalAlpha = away ? 0.55 : 1;
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.arc(MARGIN + 28, y + 32, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // name, then where it is on the right
    ctx.textAlign = 'left';
    ctx.fillStyle = away ? INK_2 : INK;
    ctx.font = `700 ${BOARD_TEXT.name}px ${FONT}`;
    const nameX = MARGIN + 66;
    const name = fitText((s) => ctx.measureText(s).width, row.name, 520);
    ctx.fillText(name, nameX, y + 32);
    const nameW = ctx.measureText(name).width;
    ctx.font = `600 ${BOARD_TEXT.where}px ${FONT}`;
    ctx.fillStyle = INK_2;
    ctx.textAlign = 'right';
    const whereRoom = W - MARGIN - 8 - (nameX + nameW + 28);
    ctx.fillText(
      fitText((s) => ctx.measureText(s).width, row.where || 'Somewhere in the house', whereRoom),
      W - MARGIN - 8,
      y + 33,
    );
    // what it is doing or asking, and how long
    ctx.textAlign = 'left';
    ctx.font = `500 ${BOARD_TEXT.status}px ${FONT}`;
    ctx.fillStyle = statusInk(row);
    const sinceW = row.since ? 190 : 0;
    ctx.fillText(
      fitText(
        (s) => ctx.measureText(s).width,
        clip(row.headline, 90),
        W - MARGIN * 2 - 40 - sinceW,
      ),
      nameX,
      y + 72,
    );
    if (row.since) {
      ctx.textAlign = 'right';
      ctx.font = `700 ${BOARD_TEXT.since}px ${FONT}`;
      ctx.fillStyle = row.status === 'waiting' ? WAITING_DEEP : INK_3;
      ctx.fillText(row.since, W - MARGIN - 8, y + 72);
    }
  });
  if (rows.length === 0) {
    ctx.fillStyle = INK_2;
    ctx.font = `500 ${BOARD_TEXT.status}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('No agents at home yet. Hire one in the office.', W / 2, H / 2);
  }
  // footer: the day's news on the left, "+N more" on the right
  ctx.fillStyle = BORDER;
  ctx.fillRect(MARGIN, H - 70, W - MARGIN * 2, 3);
  ctx.textAlign = 'right';
  let moreW = 0;
  if (more > 0) {
    ctx.font = `700 ${BOARD_TEXT.more}px ${FONT}`;
    const label = `+${more} more`;
    moreW = ctx.measureText(label).width + 48;
    ctx.fillStyle = INK;
    ctx.fillText(label, W - MARGIN, H - 34);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = INK_2;
  ctx.font = `500 ${BOARD_TEXT.footer}px ${FONT}`;
  ctx.fillText(
    fitText((s) => ctx.measureText(s).width, footer, W - MARGIN * 2 - moreW),
    MARGIN,
    H - 34,
  );
}

export class BoardScreen {
  readonly group = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private readonly screen: Mesh;
  private key = '';
  private spot: BoardSpot | null = null;
  private last: { rows: readonly BoardRow[]; footer: string; tier: string; night: number } | null =
    null;
  private disposed = false;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.group.name = 'HouseBoard';
    const frameMat = new MeshLambertMaterial({ color: '#C98F5A' });
    const bezelMat = new MeshLambertMaterial({ color: '#B98450' });
    const depth = 0.07;
    const fw = BOARD_WIDTH + 0.16;
    const fh = BOARD_HEIGHT + 0.16;
    const frame = new Mesh(new BoxGeometry(fw, fh, depth), frameMat);
    frame.position.z = depth / 2;
    const bezel = new Mesh(
      new BoxGeometry(BOARD_WIDTH + 0.04, BOARD_HEIGHT + 0.04, depth + 0.01),
      bezelMat,
    );
    bezel.position.z = depth / 2 + 0.005;
    this.screen = new Mesh(
      new PlaneGeometry(BOARD_WIDTH, BOARD_HEIGHT),
      new MeshBasicMaterial({ map: this.texture, toneMapped: false }),
    );
    this.screen.position.z = depth + 0.012;
    this.screen.name = 'BoardFace';
    // a small shelf under it, so it reads as furniture rather than a hole in the wall
    const shelf = new Mesh(new BoxGeometry(fw * 0.7, 0.04, 0.1), frameMat);
    shelf.position.set(0, -fh / 2 - 0.02, 0.07);
    this.group.add(frame, bezel, this.screen, shelf);
    this.group.visible = false;
    // the font may still be loading when the first rows are drawn: draw once more when it is here
    void document.fonts
      ?.load(`700 40px ${FONT}`)
      .then(() => {
        if (this.disposed || !this.last) return;
        this.key = '';
        this.update(this.last.rows, this.last.footer, this.last.tier, this.last.night);
      })
      .catch(() => undefined);
  }

  // Hang it on the wall (lot metres under the house group) at floor height `floorY`.
  place(spot: BoardSpot | null, floorY: number): void {
    this.spot = spot;
    if (!spot) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(spot.x, floorY + BOARD_MOUNT_Y + BOARD_HEIGHT / 2, spot.z);
    this.group.rotation.y = degToYaw(spot.rot);
  }

  get placed(): BoardSpot | null {
    return this.spot;
  }

  update(rows: readonly BoardRow[], footer: string, tier: string, night = 0): boolean {
    const shade = Math.round(night * 10) / 10;
    this.last = { rows, footer, tier, night: shade };
    const key = JSON.stringify([
      rows.map((r) => [r.id, r.name, r.color, r.status, r.headline, r.since, r.where, r.out]),
      footer,
      tier,
      shade,
    ]);
    if (key === this.key) return false;
    this.key = key;
    drawBoard(this.canvas, rows, footer, tier, shade);
    this.texture.needsUpdate = true;
    return true;
  }

  get face(): HTMLCanvasElement {
    return this.canvas;
  }

  dispose(): void {
    this.disposed = true;
    this.texture.dispose();
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
    });
    this.group.removeFromParent();
  }
}
