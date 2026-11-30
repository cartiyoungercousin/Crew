// IPC arguments for the home and the economy come from renderer pages: each one is checked.

import { describe, expect, it } from 'vitest';
import { parseFocusAgent, parseLedgerQuery } from './ipcValidation';

describe('the other home arguments', () => {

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

});
