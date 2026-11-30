import { describe, expect, it } from 'vitest';
import {
  DELIVERABLE_REQUESTS_IPC,
  isRequestId,
  parseMarkSent,
  parseCreate,
  parseMarkDelivered,
  parseReassign,
  parseUpdate,
} from './ipc';
import { MAX_WHAT } from './types';

const ok = { agentId: 'agent-1', type: 'report', what: '  Compare signups  ' };

describe('request IPC validation', () => {
  it('has one channel per call, all under one prefix', () => {
    const names = Object.values(DELIVERABLE_REQUESTS_IPC);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^deliverable-requests:/);
  });

  it('accepts a good create and trims the words', () => {
    const parsed = parseCreate({ ...ok, fileName: 'a.md', dueAt: 1_800_000_000_000 });
    expect(parsed).toEqual({
      ok: true,
      value: {
        agentId: 'agent-1',
        type: 'report',
        what: 'Compare signups',
        fileName: 'a.md',
        dueAt: 1_800_000_000_000,
      },
    });
    const bare = parseCreate(ok);
    expect(bare.ok && bare.value.dueAt).toBeNull();
    expect(bare.ok && bare.value.fileName).toBe('');
  });

  it('refuses a create that is not an object, has a bad agent, type or words', () => {
    for (const bad of [null, 'x', [], 5, undefined]) expect(parseCreate(bad).ok).toBe(false);
    expect(parseCreate({ ...ok, agentId: '' }).ok).toBe(false);
    expect(parseCreate({ ...ok, agentId: 'a b' }).ok).toBe(false);
    expect(parseCreate({ ...ok, agentId: 'x'.repeat(81) }).ok).toBe(false);
    expect(parseCreate({ ...ok, type: 'spreadsheet' }).ok).toBe(false);
    expect(parseCreate({ ...ok, type: 5 }).ok).toBe(false);
    expect(parseCreate({ ...ok, what: '   ' }).ok).toBe(false);
    expect(parseCreate({ ...ok, what: 5 }).ok).toBe(false);
    expect(parseCreate({ ...ok, what: 'x'.repeat(MAX_WHAT + 1) }).ok).toBe(false);
    expect(parseCreate({ ...ok, what: 'x'.repeat(MAX_WHAT) }).ok).toBe(true);
  });

  it('refuses a bad file name field or due time', () => {
    expect(parseCreate({ ...ok, fileName: 5 }).ok).toBe(false);
    expect(parseCreate({ ...ok, fileName: 'x'.repeat(500) }).ok).toBe(false);
    for (const dueAt of ['soon', Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, {}]) {
      expect(parseCreate({ ...ok, dueAt }).ok, String(dueAt)).toBe(false);
    }
    expect(parseCreate({ ...ok, dueAt: null }).ok).toBe(true);
  });

  it('checks request ids', () => {
    expect(isRequestId('3f1c2a4e-1111-4222-8333-444455556666')).toBe(true);
    expect(isRequestId('')).toBe(false);
    expect(isRequestId('a/b')).toBe(false);
    expect(isRequestId('x'.repeat(65))).toBe(false);
    expect(isRequestId(7)).toBe(false);
  });

  it('validates markSent, update, reassign and markDelivered', () => {
    expect(parseMarkSent({ id: 'r1', sent: true }).ok).toBe(true);
    expect(parseMarkSent({ id: 'r1', sent: 'yes' }).ok).toBe(false);
    expect(parseMarkSent({ id: '../x', sent: true }).ok).toBe(false);

    expect(parseUpdate({ id: 'r1', dueAt: null }).ok).toBe(true);
    expect(parseUpdate({ id: 'r1', dueAt: 1_800_000_000_000 }).ok).toBe(true);
    expect(parseUpdate({ id: 'r1' }).ok).toBe(false);
    expect(parseUpdate({ id: 'r1', dueAt: 'x' }).ok).toBe(false);
    expect(parseUpdate({ dueAt: null }).ok).toBe(false);

    expect(parseReassign({ id: 'r1', agentId: 'agent-2' }).ok).toBe(true);
    expect(parseReassign({ id: 'r1', agentId: '' }).ok).toBe(false);
    expect(parseReassign({ id: 'r1' }).ok).toBe(false);

    expect(parseMarkDelivered({ id: 'r1' })).toEqual({ ok: true, value: { id: 'r1' } });
    expect(parseMarkDelivered({ id: 'r1', itemId: 'a'.repeat(24) }).ok).toBe(true);
    expect(parseMarkDelivered({ id: 'r1', itemId: 'nope' }).ok).toBe(false);
    expect(parseMarkDelivered({ id: 'r1', itemId: 5 }).ok).toBe(false);
  });
});
