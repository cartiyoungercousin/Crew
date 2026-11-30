// The Crew mark as the app draws it in 2D canvases (the Wrapped card's header)

type Ctx = CanvasRenderingContext2D;

export const MARK_COLORS = {
  ink: '#3b2b26',
  cream: '#fff1dc',
  creamShade: '#eacba2',
  terracotta: '#e5805c',
  terracottaShade: '#c96a4d',
  steam: '#f5b04f',
} as const;

// Draw the mark: a flat cream mug with a terracotta band, three amber steam dashes and a dark
// outline
export function drawCrewMark(ctx: Ctx, x: number, y: number, s: number): void {
  const k = s / 1024;
  const X = (v: number): number => x + v * k;
  const Y = (v: number): number => y + v * k;
  ctx.save();

  // the outline, under everything: the body with its rounded foot, and the handle (three pixels
  // wide at 16 px)
  ctx.fillStyle = MARK_COLORS.ink;
  ctx.beginPath();
  ctx.moveTo(X(384), Y(320));
  ctx.lineTo(X(960), Y(320));
  ctx.lineTo(X(960), Y(832));
  ctx.arc(X(832), Y(832), 128 * k, 0, Math.PI / 2, false);
  ctx.lineTo(X(512), Y(960));
  ctx.arc(X(512), Y(832), 128 * k, Math.PI / 2, Math.PI, false);
  ctx.closePath();
  ctx.fill();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = MARK_COLORS.ink;
  ctx.lineWidth = 192 * k;
  ctx.beginPath();
  ctx.moveTo(X(448), Y(544));
  ctx.lineTo(X(160), Y(544));
  ctx.lineTo(X(160), Y(800));
  ctx.lineTo(X(448), Y(800));
  ctx.stroke();

  // steam: three dashes, one pixel wide at 16 px
  ctx.strokeStyle = MARK_COLORS.steam;
  ctx.lineWidth = 64 * k;
  for (const sx of [544, 672, 800]) {
    ctx.beginPath();
    ctx.moveTo(X(sx), Y(256));
    ctx.lineTo(X(sx), Y(64));
    ctx.stroke();
  }

  // the handle, cream, over the middle of its outline
  ctx.strokeStyle = MARK_COLORS.cream;
  ctx.beginPath();
  ctx.moveTo(X(448), Y(544));
  ctx.lineTo(X(160), Y(544));
  ctx.lineTo(X(160), Y(800));
  ctx.lineTo(X(448), Y(800));
  ctx.stroke();

  // the body, with the darker side away from the light and the band
  ctx.beginPath();
  ctx.moveTo(X(448), Y(384));
  ctx.lineTo(X(896), Y(384));
  ctx.lineTo(X(896), Y(832));
  ctx.arc(X(832), Y(832), 64 * k, 0, Math.PI / 2, false);
  ctx.lineTo(X(512), Y(896));
  ctx.arc(X(512), Y(832), 64 * k, Math.PI / 2, Math.PI, false);
  ctx.closePath();
  ctx.fillStyle = MARK_COLORS.cream;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = MARK_COLORS.creamShade;
  ctx.fillRect(X(768), Y(384), 128 * k, 512 * k);
  ctx.fillStyle = MARK_COLORS.terracotta;
  ctx.fillRect(X(448), Y(576), 448 * k, 128 * k);
  ctx.fillStyle = MARK_COLORS.terracottaShade;
  ctx.fillRect(X(768), Y(576), 128 * k, 128 * k);
  ctx.restore();

  ctx.restore();
}
