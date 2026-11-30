import { describe, expect, it } from 'vitest';
import {
  dayLabel,
  facetsOf,
  filterDeliverables,
  groupByDay,
  isFiltered,
  rangeStart,
  sortDeliverables,
  startOfDay,
  unseenByAgent,
  unseenCount,
} from './filters';
import type { DeliverableItem } from './types';

const NOW = new Date(2026, 10, 24, 15, 0, 0).getTime();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let n = 0;
function item(over: Partial<DeliverableItem> = {}): DeliverableItem {
  n += 1;
  return {
    id: n.toString(16).padStart(24, '0'),
    source: 'file',
    kind: 'document',
    viewer: 'markdown',
    ext: 'md',
    title: `Item ${n}`,
    name: `item-${n}.md`,
    relPath: `reports/item-${n}.md`,
    path: `/work/app/reports/item-${n}.md`,
    agentId: 'a1',
    agentName: 'Maya',
    engine: 'claude-cli',
    roomId: 'r1',
    project: 'Billing',
    turnId: `t${n}`,
    size: 100,
    excerpt: '',
    prompt: '',
    reason: 'output-folder',
    createdAt: NOW - HOUR,
    updatedAt: NOW - HOUR,
    viewedAt: null,
    pinned: false,
    hidden: false,
    unseen: true,
    missing: false,
    ...over,
  };
}

describe('filterDeliverables', () => {
  const items = [
    item({
      title: 'Q3 review',
      agentId: 'a1',
      agentName: 'Maya',
      roomId: 'r1',
      project: 'Billing',
      kind: 'report',
    }),
    item({
      title: 'Heatmap',
      agentId: 'a2',
      agentName: 'Ravi',
      roomId: 'r2',
      project: 'Web',
      kind: 'image',
      ext: 'png',
      name: 'heat.png',
      unseen: false,
      viewedAt: NOW,
    }),
    item({
      title: 'Demo',
      agentId: 'a2',
      agentName: 'Ravi',
      roomId: 'r2',
      project: 'Web',
      kind: 'video',
      updatedAt: NOW - 10 * DAY,
    }),
    item({ title: 'Old notes', hidden: true, unseen: false }),
    item({ title: 'Pinned one', pinned: true, updatedAt: NOW - 40 * DAY }),
  ];

  it('leaves hidden items out unless asked', () => {
    expect(filterDeliverables(items, {}, NOW).map((i) => i.title)).not.toContain('Old notes');
    expect(filterDeliverables(items, { showHidden: true }, NOW).map((i) => i.title)).toContain(
      'Old notes',
    );
  });

  it('narrows by project, agent and kind', () => {
    expect(filterDeliverables(items, { roomId: 'r2' }, NOW).map((i) => i.title)).toEqual([
      'Heatmap',
      'Demo',
    ]);
    expect(filterDeliverables(items, { agentId: 'a1' }, NOW).map((i) => i.title)).toEqual([
      'Q3 review',
      'Pinned one',
    ]);
    expect(filterDeliverables(items, { kind: 'image' }, NOW).map((i) => i.title)).toEqual([
      'Heatmap',
    ]);
    expect(
      filterDeliverables(items, { kind: 'all', agentId: null, roomId: null }, NOW),
    ).toHaveLength(4);
  });

  it('narrows by date from the start of the local day', () => {
    expect(rangeStart('all', NOW)).toBe(0);
    expect(rangeStart('today', NOW)).toBe(startOfDay(NOW));
    const today = filterDeliverables(items, { range: 'today' }, NOW).map((i) => i.title);
    expect(today).toEqual(['Q3 review', 'Heatmap']);
    expect(filterDeliverables(items, { range: 'week' }, NOW).map((i) => i.title)).toEqual([
      'Q3 review',
      'Heatmap',
    ]);
    expect(filterDeliverables(items, { range: 'month' }, NOW).map((i) => i.title)).toEqual([
      'Q3 review',
      'Heatmap',
      'Demo',
    ]);
  });

  it('searches every word in the title, name, agent, project, request and first lines', () => {
    expect(filterDeliverables(items, { text: 'q3' }, NOW).map((i) => i.title)).toEqual([
      'Q3 review',
    ]);
    expect(filterDeliverables(items, { text: 'ravi web' }, NOW)).toHaveLength(2);
    expect(filterDeliverables(items, { text: 'ravi billing' }, NOW)).toHaveLength(0);
    expect(filterDeliverables(items, { text: 'HEAT.PNG' }, NOW)).toHaveLength(1);
    expect(
      filterDeliverables(
        [item({ excerpt: 'Latency doubled in March', prompt: 'summarize' })],
        { text: 'latency summarize' },
        NOW,
      ),
    ).toHaveLength(1);
  });

  it('shows only unseen or only pinned when asked', () => {
    expect(filterDeliverables(items, { unseenOnly: true }, NOW).map((i) => i.title)).toEqual([
      'Q3 review',
      'Demo',
      'Pinned one',
    ]);
    expect(filterDeliverables(items, { pinnedOnly: true }, NOW).map((i) => i.title)).toEqual([
      'Pinned one',
    ]);
  });

  it('says whether a filter narrows anything', () => {
    expect(isFiltered({})).toBe(false);
    expect(isFiltered({ text: '  ' })).toBe(false);
    expect(isFiltered({ kind: 'image' })).toBe(true);
    expect(isFiltered({ range: 'week' })).toBe(true);
    expect(isFiltered({ roomId: 'r1' })).toBe(true);
  });
});

describe('sorting, grouping and counting', () => {
  it('orders newest first, with pinned ones on top, and is stable for equal times', () => {
    const a = item({ updatedAt: NOW - 3 * HOUR });
    const b = item({ updatedAt: NOW - HOUR });
    const c = item({ updatedAt: NOW - 2 * HOUR, pinned: true });
    expect(sortDeliverables([a, b, c]).map((i) => i.id)).toEqual([c.id, b.id, a.id]);
    expect(sortDeliverables([a, b, c], false).map((i) => i.id)).toEqual([b.id, c.id, a.id]);
    const x = item({ updatedAt: 5 });
    const y = item({ updatedAt: 5 });
    expect(sortDeliverables([y, x]).map((i) => i.id)).toEqual([x.id, y.id]);
  });

  it('labels days from now and groups in order', () => {
    expect(dayLabel(NOW - HOUR, NOW)).toBe('Today');
    expect(dayLabel(startOfDay(NOW) - HOUR, NOW)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 20, 9).getTime(), NOW)).toBe('Fri 20 Nov');
    expect(dayLabel(new Date(2025, 11, 31, 9).getTime(), NOW)).toBe('Wed 31 Dec 2025');
    const groups = groupByDay(
      [
        item({ updatedAt: NOW - HOUR }),
        item({ updatedAt: NOW - 2 * HOUR }),
        item({ updatedAt: startOfDay(NOW) - HOUR }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
    ]);
  });

  it('counts the unseen ones that are shown, in all and per agent', () => {
    const list = [
      item({ agentId: 'a1' }),
      item({ agentId: 'a1' }),
      item({ agentId: 'a2' }),
      item({ agentId: 'a2', unseen: false }),
      item({ agentId: 'a3', hidden: true }),
    ];
    expect(unseenCount(list)).toBe(3);
    expect([...unseenByAgent(list)]).toEqual([
      ['a1', 2],
      ['a2', 1],
    ]);
  });

  it('lists the choices the filter menus offer, with counts, leaving hidden items out', () => {
    const list = [
      item({ roomId: 'r1', project: 'Billing', agentId: 'a1', agentName: 'Maya', kind: 'report' }),
      item({ roomId: 'r1', project: 'Billing', agentId: 'a2', agentName: 'Ravi', kind: 'image' }),
      item({ roomId: 'r2', project: 'Web', agentId: 'a2', agentName: 'Ravi', kind: 'image' }),
      item({
        roomId: 'r3',
        project: 'Hidden',
        agentId: 'a9',
        agentName: 'Zed',
        kind: 'audio',
        hidden: true,
      }),
    ];
    const f = facetsOf(list);
    expect(f.projects.map((p) => [p.label, p.count])).toEqual([
      ['Billing', 2],
      ['Web', 1],
    ]);
    expect(f.agents.map((p) => [p.label, p.count])).toEqual([
      ['Maya', 1],
      ['Ravi', 2],
    ]);
    expect(f.kinds.map((p) => [p.id, p.count])).toEqual([
      ['report', 1],
      ['image', 2],
    ]);
  });
});
