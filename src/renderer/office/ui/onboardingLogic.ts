// First-run welcome: when it shows and which steps it has

import { isExternalAgent, type AdapterKind } from '@shared/agent';

export type OnboardingStep = 'connect' | 'ready';

// The agents of the user's own (terminal sessions mirrored from outside do not count).
export function ownAgentCount(agents: readonly { config: { adapter: AdapterKind } }[]): number {
  return agents.filter((a) => !isExternalAgent(a)).length;
}

export function shouldAutoShowOnboarding(input: {
  completed: boolean;
  ownAgents: number;
}): boolean {
  return !input.completed && input.ownAgents === 0;
}

export function shouldMarkCompleted(input: { completed: boolean; ownAgents: number }): boolean {
  return !input.completed && input.ownAgents > 0;
}

export function stepsFor(): OnboardingStep[] {
  return ['connect', 'ready'];
}

// "Step 1 of 2".
export function stepCaption(steps: readonly OnboardingStep[], current: OnboardingStep): string {
  return `Step ${Math.max(1, steps.indexOf(current) + 1)} of ${steps.length}`;
}
