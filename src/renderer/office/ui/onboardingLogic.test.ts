import { describe, expect, it } from 'vitest';
import type { AdapterKind } from '@shared/agent';
import {
  ownAgentCount,
  shouldAutoShowOnboarding,
  shouldMarkCompleted,
  stepCaption,
  stepsFor,
} from './onboardingLogic';
import { splitAccelerator } from './OnboardingVisuals';

const agent = (adapter: AdapterKind) => ({ config: { adapter } });

describe('ownAgentCount', () => {
  it('does not count terminal sessions mirrored from outside', () => {
    expect(ownAgentCount([])).toBe(0);
    expect(ownAgentCount([agent('external'), agent('external')])).toBe(0);
    expect(ownAgentCount([agent('external'), agent('mock'), agent('claude-cli')])).toBe(2);
  });
});

describe('when the welcome shows', () => {
  it('shows for a new install: not completed and no agent of your own', () => {
    expect(shouldAutoShowOnboarding({ completed: false, ownAgents: 0 })).toBe(true);
  });

  it('never shows once completed or skipped', () => {
    expect(shouldAutoShowOnboarding({ completed: true, ownAgents: 0 })).toBe(false);
  });

  it('never shows for an install that already has agents', () => {
    expect(shouldAutoShowOnboarding({ completed: false, ownAgents: 1 })).toBe(false);
    expect(shouldAutoShowOnboarding({ completed: true, ownAgents: 3 })).toBe(false);
  });

  it('ignores terminal sessions when deciding (they are not your agents)', () => {
    const agents = [agent('external')];
    expect(shouldAutoShowOnboarding({ completed: false, ownAgents: ownAgentCount(agents) })).toBe(
      true,
    );
  });

  it('quietly records the welcome as done for an install that has agents but no record', () => {
    expect(shouldMarkCompleted({ completed: false, ownAgents: 2 })).toBe(true);
    expect(shouldMarkCompleted({ completed: false, ownAgents: 0 })).toBe(false);
    expect(shouldMarkCompleted({ completed: true, ownAgents: 2 })).toBe(false);
  });
});

describe('steps', () => {
  it('has two steps: connect your work, then you are set', () => {
    expect(stepsFor()).toEqual(['connect', 'ready']);
  });

  it('says where you are', () => {
    expect(stepCaption(stepsFor(), 'connect')).toBe('Step 1 of 2');
    expect(stepCaption(stepsFor(), 'ready')).toBe('Step 2 of 2');
  });
});

describe('splitAccelerator', () => {
  it('splits a combination into keycaps', () => {
    expect(splitAccelerator('Ctrl+Alt+O', false)).toEqual(['Ctrl', 'Alt', 'O']);
    expect(splitAccelerator('⌘⌥O', true)).toEqual(['⌘', '⌥', 'O']);
    expect(splitAccelerator('…', false)).toEqual(['…']);
  });

  it('keeps a single talk key whole (the welcome passes mac=false for it on every platform)', () => {
    expect(splitAccelerator('F9', false)).toEqual(['F9']);
    expect(splitAccelerator('ControlRight', false)).toEqual(['ControlRight']);
    expect(splitAccelerator('`', false)).toEqual(['`']);
  });
});
