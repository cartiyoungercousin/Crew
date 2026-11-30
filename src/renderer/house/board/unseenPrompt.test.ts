import { describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { createAgentState, reduceAgent } from '@shared/agentReducer';
import type { AgentEvent } from '@shared/events';
import * as unseen from '@shared/unseenPrompt';
import { finishedText } from '../chat/prompts';
import { boardRows } from './boardRows';

const config = { id: 'a1', name: 'Scout', color: '#4f8cff' } as AgentConfig;
const lines = Object.values(unseen).filter((v): v is string => typeof v === 'string');

const titleAfter = (userMessage: string): string =>
  reduceAgent(createAgentState(config), {
    seq: 1,
    agentId: 'a1',
    turnId: 't1',
    ts: 1000,
    type: 'turn_start',
    payload: { userMessage },
  } as AgentEvent).taskTitle;

describe('a prompt Crew did not see', () => {
  it('is no task title, and a finished turn reads plainly', () => {
    expect(lines.length).toBe(5);
    for (const line of lines) {
      const taskTitle = titleAfter(line);
      expect(taskTitle).toBe('');
      const [row] = boardRows(
        [
          {
            id: 'a1',
            name: 'Scout',
            color: '#4f8cff',
            visual: 'done',
            label: '',
            taskTitle,
            approval: null,
            since: 1000,
            place: null,
          },
        ],
        2000,
      );
      expect(row?.headline).toBe('finished a task');
      expect(finishedText('Scout', taskTitle)).toBe('Scout finished a task');
    }
  });

  it('a real prompt still is, in brackets or not', () => {
    expect(titleAfter('Fix the login bug')).toBe('Fix the login bug');
    expect(titleAfter('(quick one) fix the login bug')).toBe('(quick one) fix the login bug');
  });
});
