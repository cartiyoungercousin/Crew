// One styled tooltip for the whole page

const SHOW_DELAY_MS = 380;
const WARM_MS = 500;
const GAP = 10;
const MARGIN = 8;
const ARROW_INSET = 12;

type Side = 'top' | 'bottom' | 'left' | 'right';

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

export function installTooltips(doc: Document = document): () => void {
  const el = doc.createElement('div');
  el.className = 'tooltip';
  el.setAttribute('role', 'tooltip');
  el.dataset.open = 'false';
  doc.body.appendChild(el);

  let current: Element | null = null;
  let timer: number | null = null;
  let lastHidden = 0;

  const place = (target: Element, preferred: Side) => {
    const r = target.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = doc.documentElement.clientWidth;
    const vh = doc.documentElement.clientHeight;
    const fits: Record<Side, boolean> = {
      top: r.top - GAP - h >= MARGIN,
      bottom: r.bottom + GAP + h <= vh - MARGIN,
      left: r.left - GAP - w >= MARGIN,
      right: r.right + GAP + w <= vw - MARGIN,
    };
    const side = fits[preferred]
      ? preferred
      : fits[OPPOSITE[preferred]]
        ? OPPOSITE[preferred]
        : preferred;
    let x: number;
    let y: number;
    if (side === 'top' || side === 'bottom') {
      x = r.left + r.width / 2 - w / 2;
      y = side === 'top' ? r.top - GAP - h : r.bottom + GAP;
    } else {
      y = r.top + r.height / 2 - h / 2;
      x = side === 'left' ? r.left - GAP - w : r.right + GAP;
    }
    x = Math.min(Math.max(x, MARGIN), Math.max(MARGIN, vw - w - MARGIN));
    y = Math.min(Math.max(y, MARGIN), Math.max(MARGIN, vh - h - MARGIN));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.dataset.side = side;
    const vertical = side === 'top' || side === 'bottom';
    const along = vertical ? r.left + r.width / 2 - x : r.top + r.height / 2 - y;
    const length = vertical ? w : h;
    const arrow = Math.min(
      Math.max(along, ARROW_INSET),
      Math.max(ARROW_INSET, length - ARROW_INSET),
    );
    el.style.setProperty('--tip-arrow', `${Math.round(arrow)}px`);
  };

  const show = (target: Element) => {
    const text = target.getAttribute('data-tip');
    if (!text || !target.isConnected) return;
    current = target;
    el.textContent = text;
    const kbd = target.getAttribute('data-tip-kbd');
    if (kbd) {
      el.append(' ');
      const k = doc.createElement('kbd');
      k.textContent = kbd;
      el.appendChild(k);
    }
    place(target, (target.getAttribute('data-tip-side') as Side | null) ?? 'top');
    el.dataset.open = 'true';
  };

  const hide = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    if (el.dataset.open === 'true') lastHidden = performance.now();
    el.dataset.open = 'false';
    current = null;
  };

  const find = (node: EventTarget | null): Element | null =>
    node instanceof Element ? node.closest('[data-tip]') : null;

  const onOver = (e: Event) => {
    const target = find(e.target);
    if (target === current) return;
    hide();
    if (!target) return;
    const warm = performance.now() - lastHidden < WARM_MS;
    if (warm) show(target);
    else timer = window.setTimeout(() => show(target), SHOW_DELAY_MS);
    current = target;
  };
  const onFocus = (e: Event) => {
    const target = find(e.target);
    if (target && e.target instanceof Element && e.target.matches(':focus-visible')) {
      hide();
      show(target);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') hide();
  };

  doc.addEventListener('pointerover', onOver, true);
  doc.addEventListener('pointerdown', hide, true);
  doc.addEventListener('wheel', hide, { capture: true, passive: true });
  doc.addEventListener('focusin', onFocus, true);
  doc.addEventListener('focusout', hide, true);
  doc.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', hide);
  // The pointer left the window (off an edge, onto another app that does not take the focus)
  doc.documentElement.addEventListener('mouseleave', hide);

  return () => {
    hide();
    doc.documentElement.removeEventListener('mouseleave', hide);
    doc.removeEventListener('pointerover', onOver, true);
    doc.removeEventListener('pointerdown', hide, true);
    doc.removeEventListener('wheel', hide, true);
    doc.removeEventListener('focusin', onFocus, true);
    doc.removeEventListener('focusout', hide, true);
    doc.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', hide);
    el.remove();
  };
}

export function tip(
  text: string,
  options: { side?: Side; kbd?: string } = {},
): Record<string, string> {
  return {
    'data-tip': text,
    ...(options.side ? { 'data-tip-side': options.side } : {}),
    ...(options.kbd ? { 'data-tip-kbd': options.kbd } : {}),
  };
}
