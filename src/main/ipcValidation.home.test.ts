// IPC arguments for the home and the economy come from renderer pages: each one is checked.

import { describe, expect, it } from 'vitest';
import {
  isHomeId,
  parseBuyItem,
  parseCharacterId,
  parseFocusAgent,
  parseHomeId,
  parseLedgerQuery,
  parsePinWorkSpot,
  parseSaveLayout,
  parseSnapshotExport,
  parseTierId,
  parseViewMode,
} from './ipcValidation';

const item = (over: Record<string, unknown> = {}) => ({
  uid: 'u1',
  itemId: 'plant',
  roomId: 'work',
  x: 1,
  z: 2,
  rot: 90,
  variant: null,
  ...over,
});
const room = (over: Record<string, unknown> = {}) => ({
  roomId: 'work',
  floorMat: null,
  wallMat: 'wallCream',
  items: [item()],
  ...over,
});

describe('ids', () => {
  it('accept plain ids and refuse anything path-like', () => {
    for (const good of ['plant', 'u-1', 'floor_oak', 'a'.repeat(64)])
      expect(isHomeId(good)).toBe(true);
    for (const bad of [
      '',
      '..',
      '../x',
      'C:\\x',
      'a/b',
      'a b',
      '-lead',
      'a'.repeat(65),
      7,
      null,
      {},
    ])
      expect(isHomeId(bad)).toBe(false);
  });
});

describe('parseSaveLayout', () => {
  it('accepts a normal layout and keeps only the known fields', () => {
    const r = parseSaveLayout({
      revision: 3,
      rooms: [room({ items: [item({ mountY: 1.5, on: 'u9' })] })],
    });
    expect(r).toEqual({
      ok: true,
      value: {
        revision: 3,
        rooms: [
          {
            roomId: 'work',
            floorMat: null,
            wallMat: 'wallCream',
            items: [{ ...item(), mountY: 1.5, on: 'u9' }],
          },
        ],
      },
    });
  });

  it('treats a missing variant as null', () => {
    const noVariant: Record<string, unknown> = item();
    delete noVariant.variant;
    const r = parseSaveLayout({ revision: 0, rooms: [room({ items: [noVariant] })] });
    expect(r.ok && r.value.rooms[0]!.items[0]!.variant).toBeNull();
  });

  it('refuses unknown fields, wrong types and oversize lists', () => {
    const bad: unknown[] = [
      null,
      [],
      'x',
      { revision: 0 },
      { revision: -1, rooms: [] },
      { revision: 1.5, rooms: [] },
      { revision: 0, rooms: [], extra: 1 },
      { revision: 0, rooms: [room({ extra: 1 })] },
      { revision: 0, rooms: [room({ roomId: '../x' })] },
      { revision: 0, rooms: [room({ floorMat: 'a/b' })] },
      { revision: 0, rooms: [room({ items: 'x' })] },
      { revision: 0, rooms: [room({ items: [item({ extra: 1 })] })] },
      { revision: 0, rooms: [room({ items: [item({ x: NaN })] })] },
      { revision: 0, rooms: [room({ items: [item({ x: Infinity })] })] },
      { revision: 0, rooms: [room({ items: [item({ rot: '90' })] })] },
      { revision: 0, rooms: [room({ items: [item({ uid: 'a b' })] })] },
      { revision: 0, rooms: [room({ items: [item({ mountY: 'high' })] })] },
      { revision: 0, rooms: [room({ items: [item({ on: '../x' })] })] },
      { revision: 0, rooms: Array.from({ length: 33 }, () => room()) },
      { revision: 0, rooms: [room({ items: Array.from({ length: 401 }, () => item()) })] },
    ];
    for (const b of bad)
      expect(parseSaveLayout(b), JSON.stringify(b).slice(0, 80)).toMatchObject({ ok: false });
  });

  it('carries renamed rooms (name or null) through; the name rules are HomeService’s', () => {
    const r = parseSaveLayout({ revision: 2, rooms: [], roomNames: { work: 'Studio', den: null } });
    expect(r).toEqual({
      ok: true,
      value: { revision: 2, rooms: [], roomNames: { work: 'Studio', den: null } },
    });
    expect(parseSaveLayout({ revision: 2, rooms: [] })).toEqual({
      ok: true,
      value: { revision: 2, rooms: [] },
    });
  });

  it('refuses room names of the wrong shape', () => {
    const bad: unknown[] = [
      { revision: 0, rooms: [], roomNames: null },
      { revision: 0, rooms: [], roomNames: [] },
      { revision: 0, rooms: [], roomNames: 'Studio' },
      { revision: 0, rooms: [], roomNames: { '../x': 'Studio' } },
      { revision: 0, rooms: [], roomNames: { work: 42 } },
      { revision: 0, rooms: [], roomNames: { work: { name: 'x' } } },
      { revision: 0, rooms: [], roomNames: { work: 'x'.repeat(257) } },
      {
        revision: 0,
        rooms: [],
        roomNames: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`r${i}`, 'x'])),
      },
    ];
    for (const b of bad)
      expect(parseSaveLayout(b), JSON.stringify(b).slice(0, 80)).toMatchObject({ ok: false });
  });
});

describe('the other home arguments', () => {
  it('parseBuyItem', () => {
    expect(parseBuyItem({ itemId: 'sofa' })).toEqual({ ok: true, value: { itemId: 'sofa' } });
    expect(parseBuyItem({ itemId: 'sofa', variant: 'red' })).toEqual({
      ok: true,
      value: { itemId: 'sofa', variant: 'red' },
    });
    for (const b of [
      null,
      {},
      { itemId: '' },
      { itemId: 'a/b' },
      { itemId: 'x', variant: 3 },
      { itemId: 'x', price: 0 },
    ])
      expect(parseBuyItem(b)).toMatchObject({ ok: false });
  });

  it('parseTierId accepts the five house tiers only (the old ids are gone)', () => {
    for (const t of ['cottage', 'house', 'villa', 'tower', 'skyscraper'])
      expect(parseTierId(t)).toEqual({ ok: true, value: t });
    for (const b of ['palace', '', null, 3, 'Cottage', 'desk', 'studio', 'office', 'house_garage'])
      expect(parseTierId(b)).toMatchObject({ ok: false });
  });

  it('parseHomeId and parseCharacterId', () => {
    expect(parseHomeId('nook')).toEqual({ ok: true, value: 'nook' });
    expect(parseHomeId('no ok')).toMatchObject({ ok: false });
    expect(parseCharacterId(null)).toEqual({ ok: true, value: null });
    expect(parseCharacterId('mika')).toEqual({ ok: true, value: 'mika' });
    expect(parseCharacterId('C:\\x.vrm')).toMatchObject({ ok: false });
    expect(parseCharacterId(undefined)).toMatchObject({ ok: false });
  });

  it('parsePinWorkSpot', () => {
    expect(parsePinWorkSpot('agent-1', 'u1')).toEqual({
      ok: true,
      value: { agentId: 'agent-1', uid: 'u1' },
    });
    expect(parsePinWorkSpot('agent-1', null)).toEqual({
      ok: true,
      value: { agentId: 'agent-1', uid: null },
    });
    expect(parsePinWorkSpot('', 'u1')).toMatchObject({ ok: false });
    expect(parsePinWorkSpot('a', undefined)).toMatchObject({ ok: false });
    expect(parsePinWorkSpot('a', '../x')).toMatchObject({ ok: false });
  });

  it('parseViewMode accepts office and house only', () => {
    expect(parseViewMode('office')).toEqual({ ok: true, value: 'office' });
    expect(parseViewMode('house')).toEqual({ ok: true, value: 'house' });
    for (const b of ['', 'Office', 'both', null, undefined, 1, { mode: 'house' }])
      expect(parseViewMode(b)).toMatchObject({ ok: false });
  });

  it('parseFocusAgent takes an agent id (a string: it is only ever compared with the roster), nothing else', () => {
    expect(parseFocusAgent('agent-1')).toEqual({ ok: true, value: 'agent-1' });
    for (const b of ['', 'x'.repeat(201), null, 7, undefined, {}, ['a']])
      expect(parseFocusAgent(b)).toMatchObject({ ok: false });
  });

  it('parseLedgerQuery', () => {
    expect(parseLedgerQuery(undefined)).toEqual({ ok: true, value: {} });
    expect(parseLedgerQuery(null)).toEqual({ ok: true, value: {} });
    expect(parseLedgerQuery({ before: 10, limit: 200, agentId: 'a' })).toEqual({
      ok: true,
      value: { before: 10, limit: 200, agentId: 'a' },
    });
    for (const b of [
      { limit: 0 },
      { limit: 201 },
      { limit: 1.5 },
      { before: -1 },
      { agentId: '' },
      { x: 1 },
      'x',
      [],
    ])
      expect(parseLedgerQuery(b)).toMatchObject({ ok: false });
  });

  it('parseSnapshotExport needs a real boolean', () => {
    expect(parseSnapshotExport({ includeNames: true })).toEqual({
      ok: true,
      value: { includeNames: true },
    });
    for (const b of [
      {},
      { includeNames: 'yes' },
      { includeNames: 1 },
      null,
      { includeNames: true, path: 'C:/x' },
    ])
      expect(parseSnapshotExport(b)).toMatchObject({ ok: false });
  });
});
