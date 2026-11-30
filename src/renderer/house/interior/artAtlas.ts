// the pictures on Crew House's walls

import { CanvasTexture, SRGBColorSpace } from 'three';

export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;
export const PAINTINGS = 12;
export const PHOTO_CELLS = [12, 13, 14, 15] as const;
const CELL = 256;

type Ctx = CanvasRenderingContext2D;

function bg(c: Ctx, color: string): void {
  c.fillStyle = color;
  c.fillRect(0, 0, CELL, CELL);
}

function circle(c: Ctx, x: number, y: number, r: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

function hills(c: Ctx): void {
  const g = c.createLinearGradient(0, 0, 0, CELL);
  g.addColorStop(0, '#F7C59F');
  g.addColorStop(1, '#FBE7C4');
  c.fillStyle = g;
  c.fillRect(0, 0, CELL, CELL);
  circle(c, 170, 110, 42, '#F28B4B');
  const layers = ['#E8A46B', '#C8754F', '#8A5A3C'];
  layers.forEach((col, i) => {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, 150 + i * 30);
    for (let x = 0; x <= CELL; x += 16) c.lineTo(x, 150 + i * 30 - Math.sin(x / 40 + i * 2) * 18);
    c.lineTo(CELL, CELL);
    c.lineTo(0, CELL);
    c.fill();
  });
}

function leaf(c: Ctx): void {
  bg(c, '#F4ECE0');
  c.strokeStyle = '#4F7F7A';
  c.fillStyle = '#7EA88A';
  c.lineWidth = 4;
  for (let i = 0; i < 7; i++) {
    const y = 40 + i * 28;
    const s = i % 2 ? 1 : -1;
    c.beginPath();
    c.ellipse(128 + s * 34, y, 40, 14, s * -0.5, 0, Math.PI * 2);
    c.fill();
  }
  c.beginPath();
  c.moveTo(128, 20);
  c.lineTo(128, 236);
  c.stroke();
}

function sea(c: Ctx): void {
  bg(c, '#CFE9F7');
  circle(c, 70, 70, 26, '#FFF6D8');
  const blues = ['#9CC3DD', '#74A7C9', '#4F7F9F', '#3E5C76'];
  blues.forEach((col, i) => {
    c.fillStyle = col;
    c.beginPath();
    const y0 = 120 + i * 32;
    c.moveTo(0, y0);
    for (let x = 0; x <= CELL; x += 8) c.lineTo(x, y0 + Math.sin(x / 18 + i) * 6);
    c.lineTo(CELL, CELL);
    c.lineTo(0, CELL);
    c.fill();
  });
}

function citrus(c: Ctx): void {
  bg(c, '#FFF1D6');
  const cols = ['#F6A25B', '#F6D06F', '#F28B82', '#9BB06B'];
  for (let i = 0; i < 4; i++) {
    const x = 70 + (i % 2) * 116;
    const y = 70 + Math.floor(i / 2) * 116;
    circle(c, x, y, 46, cols[i] as string);
    circle(c, x, y, 38, '#FFF6E6');
    c.strokeStyle = cols[i] as string;
    c.lineWidth = 5;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * 36, y + Math.sin(a) * 36);
      c.stroke();
    }
  }
}

function moons(c: Ctx): void {
  bg(c, '#2E3550');
  for (let i = 0; i < 5; i++) {
    const x = 36 + i * 46;
    circle(c, x, 128, 18, '#F6E7C1');
    circle(c, x + (i - 2) * 9, 128, 18 * (i === 2 ? 0 : 1), '#2E3550');
  }
  for (let i = 0; i < 30; i++) circle(c, (i * 73) % CELL, (i * 41) % 90, 1.6, '#F6E7C1');
}

function abstract(c: Ctx): void {
  bg(c, '#F4E3CF');
  circle(c, 90, 100, 60, '#E8744A');
  c.fillStyle = '#4F7F7A';
  c.fillRect(120, 60, 90, 140);
  c.fillStyle = '#F6D06F';
  c.beginPath();
  c.moveTo(30, 230);
  c.lineTo(130, 130);
  c.lineTo(230, 230);
  c.fill();
  circle(c, 190, 60, 18, '#2F2A28');
}

function nightStreet(c: Ctx): void {
  bg(c, '#3B3F66');
  for (let i = 0; i < 6; i++) {
    const h = 80 + ((i * 53) % 90);
    c.fillStyle = i % 2 ? '#2B2E4E' : '#4A4E7A';
    c.fillRect(i * 44, CELL - h, 42, h);
    c.fillStyle = '#FFC98A';
    for (let w = 0; w < 6; w++) {
      if ((i + w) % 3 === 0) continue;
      c.fillRect(i * 44 + 8 + (w % 2) * 16, CELL - h + 14 + Math.floor(w / 2) * 22, 9, 12);
    }
  }
  circle(c, 200, 50, 20, '#F6E7C1');
}

function lake(c: Ctx): void {
  bg(c, '#DDEFF2');
  c.fillStyle = '#9BB7C9';
  c.beginPath();
  c.moveTo(0, 150);
  c.lineTo(70, 60);
  c.lineTo(130, 130);
  c.lineTo(180, 80);
  c.lineTo(256, 150);
  c.fill();
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.moveTo(56, 78);
  c.lineTo(70, 60);
  c.lineTo(86, 80);
  c.fill();
  c.fillStyle = '#6E9FBF';
  c.fillRect(0, 150, CELL, 106);
  c.fillStyle = '#5E9C63';
  for (let i = 0; i < 9; i++) {
    c.beginPath();
    c.moveTo(i * 30, 160);
    c.lineTo(i * 30 + 12, 120);
    c.lineTo(i * 30 + 24, 160);
    c.fill();
  }
}

function braces(c: Ctx): void {
  bg(c, '#F6D06F');
  c.fillStyle = '#2F2A28';
  c.font = 'bold 150px ui-monospace, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('{ }', 128, 120);
  c.font = 'bold 22px ui-monospace, monospace';
  c.fillText('ship small', 128, 210);
}

function sunflower(c: Ctx): void {
  bg(c, '#BFD7F2');
  c.strokeStyle = '#5E9C63';
  c.lineWidth = 8;
  c.beginPath();
  c.moveTo(128, 250);
  c.lineTo(128, 120);
  c.stroke();
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    c.fillStyle = '#F6C445';
    c.beginPath();
    c.ellipse(128 + Math.cos(a) * 42, 100 + Math.sin(a) * 42, 24, 10, a, 0, Math.PI * 2);
    c.fill();
  }
  circle(c, 128, 100, 30, '#7A5A44');
}

function stripes(c: Ctx): void {
  const cols = ['#F28B82', '#FFF1D6', '#F6A25B', '#8FB89A', '#74B9E8', '#FFF1D6'];
  for (let i = 0; i < 12; i++) {
    c.fillStyle = cols[i % cols.length] as string;
    c.fillRect(0, i * 22, CELL, 22);
  }
  circle(c, 128, 128, 50, '#2F2A28');
  circle(c, 128, 128, 40, '#FFF1D6');
}

function houseplant(c: Ctx): void {
  bg(c, '#F2DC9B');
  c.fillStyle = '#D98E73';
  c.fillRect(96, 170, 64, 60);
  const greens = ['#4B8A5B', '#5E9C63', '#78B36E'];
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.32;
    c.fillStyle = greens[i % 3] as string;
    c.beginPath();
    c.ellipse(
      128 + Math.cos(a) * 60,
      160 + Math.sin(a) * 70,
      16,
      34,
      a + Math.PI / 2,
      0,
      Math.PI * 2,
    );
    c.fill();
  }
}

const DRAW: ((c: Ctx) => void)[] = [
  hills,
  leaf,
  sea,
  citrus,
  moons,
  abstract,
  nightStreet,
  lake,
  braces,
  sunflower,
  stripes,
  houseplant,
];

export class ArtAtlas {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  private readonly ctx: Ctx;
  private photoKey = '';
  // The painting each photo cell shows until a photo takes it (the first frames of the house).
  private fallbacks: number[] = [];
  private photos: string[] = [];
  private drawing: Promise<number> = Promise.resolve(0);

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CELL * ATLAS_COLS;
    this.canvas.height = CELL * ATLAS_ROWS;
    this.ctx = this.canvas.getContext('2d') as Ctx;
    for (let i = 0; i < DRAW.length; i++) this.paint(i, i);
    for (let k = 0; k < PHOTO_CELLS.length; k++) this.paint(PHOTO_CELLS[k] as number, k);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  private paint(cell: number, index: number): void {
    const c = this.ctx;
    const draw = DRAW[index % DRAW.length] as (c: Ctx) => void;
    c.save();
    c.translate((cell % ATLAS_COLS) * CELL, Math.floor(cell / ATLAS_COLS) * CELL);
    c.beginPath();
    c.rect(0, 0, CELL, CELL);
    c.clip();
    draw(c);
    c.restore();
  }

  setFallbacks(paintings: readonly number[]): void {
    this.fallbacks = paintings.slice(0, PHOTO_CELLS.length);
    this.photoKey = '';
    void this.setPhotos(this.photos);
  }

  setPhotos(urls: readonly string[]): Promise<number> {
    this.photos = urls.slice(0, PHOTO_CELLS.length);
    const key =
      this.fallbacks.join(',') +
      '|' +
      this.photos.map((u) => u.length + ':' + u.slice(-24)).join('|');
    if (key === this.photoKey) return this.drawing;
    this.photoKey = key;
    const list = [...this.photos];
    const fallbacks = [...this.fallbacks];
    this.drawing = this.drawing.then(() => this.redraw(list, fallbacks));
    return this.drawing;
  }

  private async redraw(list: readonly string[], fallbacks: readonly number[]): Promise<number> {
    const c = this.ctx;
    let drawn = 0;
    for (let i = 0; i < PHOTO_CELLS.length; i++) {
      const cell = PHOTO_CELLS[i] as number;
      const url = list[i];
      let ok = false;
      if (url) {
        try {
          const img = new Image();
          img.src = url;
          await img.decode();
          // cover the square cell from the middle of the photo
          const s = Math.min(img.width, img.height);
          c.drawImage(
            img,
            (img.width - s) / 2,
            (img.height - s) / 2,
            s,
            s,
            (cell % ATLAS_COLS) * CELL,
            Math.floor(cell / ATLAS_COLS) * CELL,
            CELL,
            CELL,
          );
          ok = true;
          drawn++;
        } catch {
          // a photo that does not decode shows the painting instead
        }
      }
      if (!ok) this.paint(cell, fallbacks[i] ?? i);
    }
    this.texture.needsUpdate = true;
    return drawn;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
