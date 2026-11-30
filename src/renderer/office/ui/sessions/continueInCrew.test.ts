import { describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { sessionRefOf } from './continueInCrew';

const config = (over: Partial<AgentConfig>): Pick<{ config: AgentConfig }, 'config'> => ({
  config: { id: 'a', adapter: 'external', ...over } as AgentConfig,
});

describe('sessionRefOf', () => {
  it('names the session a terminal-session character mirrors', () => {
    expect(
      sessionRefOf(config({ external: { sessionId: 's1', cwd: 'C:\\work\\shop', seen: 'hook' } })),
    ).toEqual({ engine: 'claude-cli', sessionId: 's1', folder: 'C:\\work\\shop' });
    expect(
      sessionRefOf(
        config({
          external: { sessionId: 'x', cwd: '/w', seen: 'transcript', engine: 'codex-cli' },
        }),
      )?.engine,
    ).toBe('codex-cli');
  });

  it("is null for the owner's own agents", () => {
    expect(sessionRefOf(config({ adapter: 'claude-cli' }))).toBeNull();
    expect(sessionRefOf(config({ adapter: 'external' }))).toBeNull();
  });
});
