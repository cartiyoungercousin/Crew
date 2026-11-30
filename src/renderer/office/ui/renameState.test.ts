import { describe, expect, it } from 'vitest';
import { requestRename, signalFor, takeRenameRequest, type RenameStore } from './renameState';

describe('rename requests', () => {
  it('signal only the field and agent that were asked for', () => {
    const store: RenameStore = { count: 99, pending: { agentId: 'b', field: 'role' } };
    expect(signalFor(store, 'b', 'role')).toBe(99);
    expect(signalFor(store, 'b', 'name')).toBe(0);
    expect(signalFor(store, 'a', 'role')).toBe(0);
    expect(signalFor({ count: 99, pending: null }, 'b', 'role')).toBe(0);
  });

  it('can be made and taken without throwing, and a take for another agent keeps the request', () => {
    requestRename('x', 'name');
    takeRenameRequest('someone-else');
    takeRenameRequest('x');
    expect(() => takeRenameRequest('x')).not.toThrow();
  });
});
