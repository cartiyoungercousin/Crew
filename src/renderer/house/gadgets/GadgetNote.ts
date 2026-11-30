// What the useful pieces say and show on screen (Crew House gadgets)

const CARD_STYLE = [
  'position:absolute',
  'left:50%',
  'bottom:132px',
  'transform:translateX(-50%) translateY(8px)',
  'max-width:min(520px,80vw)',
  'padding:12px 16px 13px',
  'border-radius:14px',
  'background:rgba(255,250,242,0.95)',
  'color:#3B2F2A',
  'box-shadow:0 8px 28px rgba(40,24,10,0.22)',
  'font:500 14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif',
  'pointer-events:none',
  'opacity:0',
  'transition:opacity 220ms ease, transform 220ms ease',
  'z-index:6',
].join(';');

export class GadgetNote {
  private card: HTMLDivElement | null = null;
  private veil: HTMLDivElement | null = null;
  private sky: HTMLCanvasElement | null = null;
  private timer: number | null = null;
  last: { title: string; text: string } | null = null;

  constructor(private readonly host: () => HTMLElement | null) {}

  show(title: string, text: string, seconds = 5): void {
    this.last = { title, text };
    const host = this.host();
    if (!host) return;
    if (!this.card) {
      this.card = document.createElement('div');
      this.card.className = 'crew-gadget-note';
      this.card.setAttribute('role', 'status');
      this.card.style.cssText = CARD_STYLE;
    }
    if (this.card.parentElement !== host) host.appendChild(this.card);
    this.card.replaceChildren();
    const k = document.createElement('div');
    k.textContent = title;
    k.style.cssText =
      'font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#B8653F;font-weight:700;margin-bottom:3px';
    const t = document.createElement('div');
    t.textContent = text;
    this.card.append(k, t);
    requestAnimationFrame(() => {
      if (!this.card) return;
      this.card.style.opacity = '1';
      this.card.style.transform = 'translateX(-50%) translateY(0)';
    });
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), seconds * 1000);
  }

  hide(): void {
    if (!this.card) return;
    this.card.style.opacity = '0';
    this.card.style.transform = 'translateX(-50%) translateY(8px)';
  }

  sleepFade(onDark: () => void, reduced: boolean): void {
    const host = this.host();
    if (!host) {
      onDark();
      return;
    }
    if (!this.veil) {
      this.veil = document.createElement('div');
      this.veil.style.cssText =
        'position:absolute;inset:0;background:#0E1020;opacity:0;pointer-events:none;z-index:7;transition:opacity 900ms ease';
    }
    if (this.veil.parentElement !== host) host.appendChild(this.veil);
    const veil = this.veil;
    veil.style.transition = reduced ? 'none' : 'opacity 900ms ease';
    requestAnimationFrame(() => (veil.style.opacity = '1'));
    window.setTimeout(
      () => {
        onDark();
        window.setTimeout(() => (veil.style.opacity = '0'), reduced ? 50 : 700);
      },
      reduced ? 50 : 1100,
    );
  }

  showSky(night: number, seed: number): void {
    const host = this.host();
    if (!host) return;
    if (!this.sky) {
      this.sky = document.createElement('canvas');
      this.sky.className = 'crew-gadget-sky';
      this.sky.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:6;opacity:0;transition:opacity 400ms ease';
    }
    if (this.sky.parentElement !== host) host.appendChild(this.sky);
    const c = this.sky;
    const w = (c.width = Math.max(320, host.clientWidth));
    const h = (c.height = Math.max(240, host.clientHeight));
    const g = c.getContext('2d');
    if (g) drawSky(g, w, h, night, seed);
    requestAnimationFrame(() => (c.style.opacity = '1'));
  }

  hideSky(): void {
    if (this.sky) this.sky.style.opacity = '0';
  }

  get skyShown(): boolean {
    return !!this.sky && this.sky.style.opacity === '1';
  }

  dispose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.card?.remove();
    this.veil?.remove();
    this.sky?.remove();
    this.card = this.veil = null;
    this.sky = null;
  }
}

export function drawSky(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  night: number,
  seed: number,
): void {
  let s = seed >>> 0 || 7;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const r = Math.min(w, h) * 0.42;
  const cx = w / 2;
  const cy = h / 2;
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#05060C';
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.clip();
  const dark = night > 0.45;
  const sky = g.createRadialGradient(cx, cy - r * 0.2, r * 0.1, cx, cy, r);
  if (dark) {
    sky.addColorStop(0, '#1C2550');
    sky.addColorStop(1, '#070A1C');
  } else {
    sky.addColorStop(0, '#9FD3F5');
    sky.addColorStop(1, '#5FA9DD');
  }
  g.fillStyle = sky;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (dark) {
    for (let i = 0; i < 260; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * r;
      const big = rand() < 0.08;
      g.fillStyle = `rgba(255,${235 + Math.floor(rand() * 20)},${200 + Math.floor(rand() * 55)},${0.4 + rand() * 0.6})`;
      g.beginPath();
      g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, big ? 1.8 : 0.9, 0, Math.PI * 2);
      g.fill();
    }
    // a constellation: a dipper of seven stars joined by faint lines
    const dip: [number, number][] = [
      [-0.5, -0.1],
      [-0.32, -0.16],
      [-0.16, -0.12],
      [0.0, -0.02],
      [0.08, 0.16],
      [0.3, 0.18],
      [0.32, -0.02],
    ];
    g.strokeStyle = 'rgba(180,200,255,0.35)';
    g.lineWidth = 1;
    g.beginPath();
    dip.forEach(([x, y], i) =>
      i ? g.lineTo(cx + x * r, cy + y * r) : g.moveTo(cx + x * r, cy + y * r),
    );
    g.lineTo(cx + dip[3]![0] * r, cy + dip[3]![1] * r);
    g.stroke();
    g.fillStyle = '#FFF6DA';
    for (const [x, y] of dip) {
      g.beginPath();
      g.arc(cx + x * r, cy + y * r, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    // the moon, with a few craters
    const mx = cx + r * 0.42;
    const my = cy - r * 0.4;
    const mr = r * 0.16;
    const glowG = g.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 2.4);
    glowG.addColorStop(0, 'rgba(255,248,220,0.35)');
    glowG.addColorStop(1, 'rgba(255,248,220,0)');
    g.fillStyle = glowG;
    g.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    g.fillStyle = '#F4EBD0';
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(190,175,140,0.55)';
    for (const [x, y, k] of [
      [-0.3, -0.2, 0.22],
      [0.25, 0.1, 0.16],
      [-0.05, 0.35, 0.12],
    ] as const) {
      g.beginPath();
      g.arc(mx + x * mr, my + y * mr, k * mr, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 6; i++) {
      const x = cx + (rand() - 0.5) * r * 1.6;
      const y = cy + (rand() - 0.5) * r * 1.4;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.arc(
          x + k * r * 0.07,
          y + Math.sin(k) * r * 0.03,
          r * (0.06 + rand() * 0.05),
          0,
          Math.PI * 2,
        );
        g.fill();
      }
    }
  }
  g.restore();
  // the eyepiece rim and the crosshair
  g.strokeStyle = '#2B2F3A';
  g.lineWidth = r * 0.06;
  g.beginPath();
  g.arc(cx, cy, r + r * 0.03, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(cx - r, cy);
  g.lineTo(cx + r, cy);
  g.moveTo(cx, cy - r);
  g.lineTo(cx, cy + r);
  g.stroke();
  g.fillStyle = 'rgba(255,250,242,0.85)';
  g.font = '500 14px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(
    dark
      ? 'The night sky. Press E or walk to step back.'
      : 'Clouds drifting by. Come back after dark for the stars.',
    cx,
    cy + r + 32,
  );
}
