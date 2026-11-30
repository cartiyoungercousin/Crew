import { describe, expect, it } from 'vitest';
import { buildArgs } from './buildArgs';

const cfg = { permissionProfile: 'read_only', model: null } as const;
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe('buildArgs: the session name', () => {
  it('names a first turn after the agent', () => {
    expect(after(buildArgs(cfg, null, { name: 'Scout' }), '--name')).toBe('Scout');
  });

  it('does not rename a session that already exists', () => {
    expect(buildArgs(cfg, 'abc-123', { name: 'Scout' })).not.toContain('--name');
  });

  it('names a copy (a new session) even though it resumes one', () => {
    const args = buildArgs(cfg, 'abc-123', { name: 'Scout', forkSession: true });
    expect(after(args, '--name')).toBe('Scout');
    expect(args).toContain('--fork-session');
  });

  it('cleans the name: one line, no control characters, no leading dashes, capped', () => {
    expect(after(buildArgs(cfg, null, { name: '  --Scout\n\tTwo  ' }), '--name')).toBe('Scout Two');
    expect(after(buildArgs(cfg, null, { name: 'x'.repeat(200) }), '--name')).toHaveLength(60);
  });

  it('leaves the flag out when nothing usable is left of the name', () => {
    expect(buildArgs(cfg, null, { name: ' --- ' })).not.toContain('--name');
    expect(buildArgs(cfg, null, { name: '' })).not.toContain('--name');
    expect(buildArgs(cfg, null)).not.toContain('--name');
  });

  it('never lets a name look like a flag to the CLI', () => {
    const args = buildArgs(cfg, null, { name: '--dangerously-skip-permissions' });
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(after(args, '--name')).toBe('dangerously-skip-permissions');
  });
});
