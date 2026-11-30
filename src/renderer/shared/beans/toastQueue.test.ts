import { describe, expect, it } from 'vitest';
import {
  MAX_WAITING,
  TOAST_GAP_MS,
  TOAST_IN_MS,
  TOAST_MS,
  TOAST_OUT_MS,
  ToastQueue,
  type ToastItem,
} from './toastQueue';
import { howBeansWork } from './howBeansWork';
import { ACHIEVEMENTS, RULES } from '@shared/home/economy';

const toast = (id: string, reward = 50): ToastItem => ({
  id,
  title: `Title ${id}`,
  description: 'Do the thing.',
  reward,
  icon: 'hire',
});

describe('ToastQueue', () => {
  it('shows a card at once when nothing else is showing, and goes through in, hold, out', () => {
    const q = new ToastQueue();
    q.push(toast('a'), 1000);
    expect(q.update(1000)).toMatchObject({ phase: 'in', item: { id: 'a' } });
    expect(q.update(1000 + TOAST_IN_MS)).toMatchObject({ phase: 'hold' });
    expect(q.update(1000 + TOAST_MS - TOAST_OUT_MS)).toMatchObject({ phase: 'out' });
    expect(q.update(1000 + TOAST_MS - 1)).toMatchObject({ phase: 'out' });
  });

  it('dismisses itself after 5 seconds', () => {
    const q = new ToastQueue();
    q.push(toast('a'), 0);
    expect(TOAST_MS).toBe(5000);
    expect(q.update(TOAST_MS).item).toBeNull();
  });

  it('queues a second card and shows it after the first leaves, with a short gap', () => {
    const q = new ToastQueue();
    q.push(toast('a'), 0);
    q.push(toast('b'), 100);
    expect(q.update(200)).toMatchObject({ item: { id: 'a' }, waiting: 1 });
    expect(q.update(TOAST_MS).item).toBeNull(); // the gap
    expect(q.update(TOAST_MS + TOAST_GAP_MS - 1).item).toBeNull();
    expect(q.update(TOAST_MS + TOAST_GAP_MS)).toMatchObject({ item: { id: 'b' }, phase: 'in' });
    expect(q.update(TOAST_MS + TOAST_GAP_MS + TOAST_MS).item).toBeNull();
  });

  it('never shows the same achievement twice', () => {
    const q = new ToastQueue();
    q.push(toast('a'), 0);
    q.push(toast('a'), 10);
    expect(q.update(10).waiting).toBe(0);
    q.update(TOAST_MS + TOAST_GAP_MS);
    expect(q.update(TOAST_MS + TOAST_GAP_MS + 10).item).toBeNull();
  });

  it('folds a long run into one "N more" card instead of making the owner wait', () => {
    const q = new ToastQueue();
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) q.push(toast(id, 100), 0);
    const seen: string[] = [];
    let t = 0;
    for (let i = 0; i < 70; i++) {
      const v = q.update(t);
      if (v.item && seen[seen.length - 1] !== v.item.id) seen.push(v.item.id);
      t += 500;
    }
    expect(seen.slice(0, 1 + MAX_WAITING)).toEqual(['a', 'b', 'c']);
    expect(seen).toHaveLength(4);
    expect(seen[3]).toMatch(/^more:/);
  });

  it('adds up the Beans of the folded card and says how many', () => {
    const q = new ToastQueue();
    for (const id of ['a', 'b', 'c', 'd', 'e']) q.push(toast(id, 100), 0);
    let folded: ToastItem | null = null;
    for (let t = 0; t < 40_000 && !folded; t += 250) {
      const item = q.update(t).item;
      if (item?.id.startsWith('more:')) folded = item;
    }
    expect(folded?.title).toBe('2 more achievements');
    expect(folded?.reward).toBe(200);
  });

  it('shows a lone overflow card as itself, not as "1 more"', () => {
    const q = new ToastQueue();
    for (const id of ['a', 'b', 'c', 'd']) q.push(toast(id), 0);
    const ids: string[] = [];
    for (let t = 0; t < 30_000; t += 250) {
      const item = q.update(t).item;
      if (item && ids[ids.length - 1] !== item.id) ids.push(item.id);
    }
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
  });

  it('lets the owner close a card early: it leaves and the next one comes', () => {
    const q = new ToastQueue();
    q.push(toast('a'), 0);
    q.push(toast('b'), 0);
    q.dismiss(1000);
    expect(q.update(1000)).toMatchObject({ item: { id: 'a' }, phase: 'out' });
    expect(q.update(1000 + TOAST_OUT_MS).item).toBeNull();
    expect(q.update(1000 + TOAST_OUT_MS + TOAST_GAP_MS).item?.id).toBe('b');
  });

  it('tells the host when to look again', () => {
    const q = new ToastQueue();
    expect(q.nextChangeIn(0)).toBeNull();
    q.push(toast('a'), 0);
    q.update(0);
    expect(q.nextChangeIn(0)).toBe(TOAST_IN_MS);
    expect(q.nextChangeIn(TOAST_IN_MS)).toBe(TOAST_MS - TOAST_OUT_MS - TOAST_IN_MS);
    expect(q.nextChangeIn(TOAST_MS - TOAST_OUT_MS)).toBe(TOAST_OUT_MS);
  });
});

describe('howBeansWork', () => {
  const how = howBeansWork();
  const all = [
    how.intro,
    ...how.earns.lines,
    ...how.boosts.lines,
    ...how.never.lines,
    how.spending,
  ].join('\n');

  it('takes every number from the real rules', () => {
    expect(how.earns.lines[0]).toContain(`${RULES.turnDone}`);
    expect(how.earns.lines[0]).toContain(`up to ${RULES.maxFilesCounted}`);
    expect(all).toContain(`${RULES.reviewAccepted}`);
    expect(all).toContain(`${RULES.softCapTurns} finished tasks`);
    expect(all).toContain(`${Math.round(RULES.comfortBonusMax * 100)}%`);
    const rewards = ACHIEVEMENTS.map((a) => a.reward);
    expect(how.earns.lines.at(-1)).toContain(`${Math.min(...rewards)} to ${Math.max(...rewards)}`);
  });

  it('lists what earns and what never does', () => {
    expect(how.earns.lines.length).toBeGreaterThanOrEqual(7);
    expect(how.never.lines.join(' ')).toMatch(/tokens/i);
    expect(how.never.lines.join(' ')).toMatch(/starts on its own/i);
  });

  it('says plainly that answering a request pays the same either way, and never hints one answer is worth more', () => {
    expect(all).toMatch(/Allow and Deny pay the same/);
    expect(all).not.toMatch(/allow(ing)? (earns|pays|gets|is worth)/i);
    expect(all).not.toMatch(/deny(ing)? (earns|pays|costs|loses)/i);
    expect(all).not.toMatch(/\bdenied\b/i);
  });

  it('is short: no section longer than ten lines, no line over 200 characters', () => {
    for (const lines of [how.earns.lines, how.boosts.lines, how.never.lines]) {
      expect(lines.length).toBeLessThanOrEqual(10);
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(200);
    }
  });
});
