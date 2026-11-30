import type { AgentConfig } from '@shared/agent';

export function identityKey(config: Pick<AgentConfig, 'name' | 'role' | 'color'>): string {
  return `${config.name}\u0000${config.role}\u0000${config.color}`;
}
