import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
} from 'three';
import { BOT_SIGN_TITLE, MAILBOX_CARD } from '@shared/home/bots';
import { COMING_SOON } from '@shared/house/comingSoon';
import { toonMaterial } from '../../office/scene/style/toon';

const FONT = '"Figtree Variable", Figtree, "Segoe UI", system-ui, sans-serif';
const INK = '#4A3B32';
const CREAM = '#FFF1D6';
const TIMBER = '#9A7450';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function robot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(0, -62);
  ctx.lineTo(0, -82);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -90, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, -62, -62, 124, 100, 26);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  for (const x of [-24, 24]) {
    ctx.beginPath();
    ctx.arc(x, -22, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, -10, 24, 0.25 * Math.PI, 0.75 * Math.PI);
  ctx.stroke();
  // ears
  ctx.fillStyle = color;
  for (const x of [-70, 70]) {
    roundRect(ctx, x - 8, -34, 16, 34, 7);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBotSign(canvas: HTMLCanvasElement, houseName: string, accent: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 6, 6, w - 12, h - 12, 44);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.lineWidth = 16;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  roundRect(ctx, 24, 24, w - 48, h - 48, 32);
  ctx.stroke();
  robot(ctx, 150, 188, 1.25, accent);
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 150px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(BOT_SIGN_TITLE.split(' ')[0] ?? 'BOT', 290, 180);
  ctx.fillText(BOT_SIGN_TITLE.split(' ')[1] ?? 'HOUSE', 290, 330);
  ctx.fillStyle = accent;
  ctx.font = `700 64px ${FONT}`;
  ctx.fillText(houseName, 292, 424);
  ctx.fillStyle = INK;
  ctx.globalAlpha = 0.7;
  ctx.font = `600 38px ${FONT}`;
  ctx.fillText('a friendly neighbour (a bot)', 292, 470);
  ctx.globalAlpha = 1;
}

export function drawMailboxCard(canvas: HTMLCanvasElement, accent: string, soon = false): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 4, 4, w - 8, h - 8, 26);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = accent;
  ctx.stroke();
  // an envelope
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.fillStyle = '#fff';
  roundRect(ctx, 28, 36, 92, 64, 10);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(30, 42);
  ctx.lineTo(74, 76);
  ctx.lineTo(118, 42);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.font = `800 52px ${FONT}`;
  if (soon) {
    // friends' houses are not offered yet: the card says so (shared/house/comingSoon.ts)
    ctx.fillText(COMING_SOON.mailboxTitle, 140, 70);
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText(COMING_SOON.mailboxLine, 140, 122);
    ctx.font = `600 30px ${FONT}`;
    ctx.globalAlpha = 0.75;
    ctx.fillText('Kept for a friend. Press E to read.', 30, 172);
    ctx.globalAlpha = 1;
    return;
  }
  ctx.fillText('Waiting for', 140, 70);
  ctx.fillText('a friend', 140, 124);
  ctx.font = `600 30px ${FONT}`;
  ctx.globalAlpha = 0.75;
  ctx.fillText('Invite one to move in.', 30, 172);
  ctx.globalAlpha = 1;
  void MAILBOX_CARD;
}

interface Owned {
  geometries: BufferGeometry[];
  materials: Material[];
  textures: CanvasTexture[];
}

function canvasTexture(
  draw: (c: HTMLCanvasElement) => void,
  w: number,
  h: number,
  own: Owned,
): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  own.textures.push(t);
  return t;
}

// A face on a board: both sides, so the text reads from the street and from the lawn.
function faces(tex: CanvasTexture, w: number, h: number, own: Owned): Mesh[] {
  const geo = new PlaneGeometry(w, h);
  own.geometries.push(geo);
  const mat = new MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05 });
  own.materials.push(mat);
  const front = new Mesh(geo, mat);
  front.position.z = 0.045;
  const back = new Mesh(geo, mat);
  back.rotation.y = Math.PI;
  back.position.z = -0.045;
  return [front, back];
}

export class BotSign {
  readonly group = new Group();
  private readonly own: Owned = { geometries: [], materials: [], textures: [] };

  constructor(houseName: string, accent: string) {
    this.group.name = `BotSign:${houseName}`;
    const own = this.own;
    const post = new BoxGeometry(0.14, 2.5, 0.14);
    own.geometries.push(post);
    const timber = toonMaterial(TIMBER);
    for (const x of [-1.05, 1.05]) {
      const m = new Mesh(post, timber);
      m.position.set(x, 1.25, 0);
      m.castShadow = true;
      this.group.add(m);
    }
    // the board: a thick cream slab with a border, hung between the posts, and a small roof over it
    const slab = new BoxGeometry(2.4, 1.2, 0.08);
    own.geometries.push(slab);
    const body = new Mesh(slab, toonMaterial(CREAM));
    body.position.y = 1.55;
    this.group.add(body);
    const tex = canvasTexture((c) => drawBotSign(c, houseName, accent), 1024, 512, own);
    for (const f of faces(tex, 2.36, 1.18, own)) {
      f.position.y = 1.55;
      this.group.add(f);
    }
    const cap = new BoxGeometry(2.7, 0.1, 0.34);
    own.geometries.push(cap);
    const capMesh = new Mesh(cap, toonMaterial(accent));
    capMesh.position.y = 2.58;
    capMesh.castShadow = true;
    this.group.add(capMesh);
    // a bobble on each post
    const bob = new BoxGeometry(0.2, 0.2, 0.2);
    own.geometries.push(bob);
    for (const x of [-1.05, 1.05]) {
      const m = new Mesh(bob, toonMaterial(accent));
      m.position.set(x, 2.6, 0);
      this.group.add(m);
    }
    this.group.traverse((o) => {
      o.userData.noAO = true;
    });
  }

  dispose(): void {
    for (const g of this.own.geometries) g.dispose();
    for (const m of this.own.materials) m.dispose();
    for (const t of this.own.textures) t.dispose();
    this.group.removeFromParent();
  }
}

export class MailboxCard {
  readonly group = new Group();
  private readonly own: Owned = { geometries: [], materials: [], textures: [] };

  constructor(accent: string, soon = false) {
    this.group.name = 'MailboxCard';
    const own = this.own;
    const stake = new BoxGeometry(0.05, 0.62, 0.05);
    own.geometries.push(stake);
    const s = new Mesh(stake, toonMaterial(TIMBER));
    s.position.y = 0.31;
    this.group.add(s);
    const tex = canvasTexture((c) => drawMailboxCard(c, accent, soon), 512, 256, own);
    const slab = new BoxGeometry(0.62, 0.31, 0.03);
    own.geometries.push(slab);
    const card = new Mesh(slab, toonMaterial(CREAM));
    card.position.y = 0.76;
    this.group.add(card);
    for (const f of faces(tex, 0.6, 0.29, own)) {
      f.position.y = 0.76;
      f.position.z = f.position.z > 0 ? 0.02 : -0.02;
      this.group.add(f);
    }
    this.group.traverse((o) => {
      o.userData.noAO = true;
    });
  }

  dispose(): void {
    for (const g of this.own.geometries) g.dispose();
    for (const m of this.own.materials) m.dispose();
    for (const t of this.own.textures) t.dispose();
    this.group.removeFromParent();
  }
}
