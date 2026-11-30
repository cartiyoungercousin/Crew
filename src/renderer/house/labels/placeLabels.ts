import { clampAnchor } from '../../office/scene/bubblePlacement';
import { chooseExpanded, type Obstacle, type StackItem } from '../../office/scene/bubbleStack';
import { declutter, labelPriority, type LabelBox } from '../../office/scene/declutter';
import type { HouseActor } from '../agents/HouseActor';
import type { Projected } from '../HouseScene';

export interface LabelEntry {
  id: string;
  actor: HouseActor;
  visual: string;
  // Drawn at all (its level shows and it is in the house).
  shown: boolean;
  noBubble?: boolean;
}

export function placeHouseLabels(
  entries: readonly LabelEntry[],
  project: (actor: HouseActor, out: Projected) => void,
  viewport: { w: number; h: number },
  hovered: string | null,
): void {
  const wall = Date.now();
  const placed: { id: string; box: LabelBox; ax: number; ay: number; actor: HouseActor }[] = [];
  for (const e of entries) {
    const label = e.actor.label;
    if (!e.shown) {
      label.setVisible(false);
      e.actor.bubble.setCollapsed(true);
      if (e.actor.bubble.shown) e.actor.bubble.element.style.visibility = 'hidden';
      continue;
    }
    e.actor.bubble.element.style.visibility = e.noBubble ? 'hidden' : '';
    label.tickWait(wall);
    project(e.actor, e.actor.labelPoint);
    const raw = e.actor.labelPoint;
    const onScreen = raw.x >= 0 && raw.x <= viewport.w && raw.y >= 0 && raw.y <= viewport.h;
    label.setVisible(onScreen);
    if (!onScreen) continue;
    const size = label.size();
    const anchor = clampAnchor(raw, size, viewport);
    placed.push({
      id: e.id,
      ax: anchor.x,
      ay: anchor.y,
      actor: e.actor,
      box: {
        id: e.id,
        x: anchor.x - size.w / 2,
        y: anchor.y - size.h,
        w: size.w,
        h: size.h,
        priority: labelPriority(e.visual, false),
      },
    });
  }
  const nudges = declutter(placed.map((p) => p.box));
  const final = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const p of placed) {
    const y = p.ay + (nudges.get(p.id)?.dy ?? 0);
    p.actor.label.place(p.ax, y, p.ay);
    final.set(p.id, { x: p.ax, y, w: p.box.w, h: p.box.h });
  }
  // Approval bubbles: above the label; one full card at a time.
  const anchors = new Map<string, { x: number; y: number }>();
  const stack: StackItem[] = [];
  for (const e of entries) {
    const bubble = e.actor.bubble;
    if (!e.shown || !bubble.shown || e.noBubble) continue;
    const f = final.get(e.id);
    const raw = e.actor.labelPoint;
    const anchor = f ? { x: f.x, y: f.y - f.h - 2 } : { x: raw.x, y: raw.y };
    anchors.set(e.id, anchor);
    const rect = bubble.expandedRect(anchor, viewport);
    const since = bubble.since;
    if (rect && since !== null) stack.push({ id: e.id, rect, since, selected: e.id === hovered });
  }
  const obstacles: Obstacle[] = [...final].map(([id, f]) => ({
    id,
    rect: { x: f.x - f.w / 2, y: f.y - f.h, w: f.w, h: f.h },
  }));
  const expanded = chooseExpanded(stack, obstacles, 4, 1);
  for (const [id, anchor] of anchors) {
    const e = entries.find((x) => x.id === id);
    if (!e) continue;
    e.actor.bubble.setCollapsed(!expanded.has(id));
    e.actor.bubble.placeAt(anchor, viewport);
  }
  for (const e of entries)
    e.actor.label.setClickable(e.shown && e.actor.bubble.shown && e.actor.bubble.isCollapsed);
}
