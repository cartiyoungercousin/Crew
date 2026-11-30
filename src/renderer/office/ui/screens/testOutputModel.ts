import type { AgentState } from '@shared/agent';
import { agoText } from '@shared/timeline';
import { trafficLightState } from '../../scene/deskProps';

export const MAX_OUTPUT_CHARS = 4096;

export type TestResult = 'pass' | 'fail' | 'running' | 'none';

export interface TestOutputModel {
  agentId: string;
  name: string;
  color: string;
  result: TestResult;
  /** "Passed" / "Failed" / "Running" / "No test yet" */
  resultText: string;
  command: string | null;
  ago: string | null;
  output: string | null;
}

export function lastOutput(output: string | undefined | null): string | null {
  if (!output || output.trim() === '') return null;
  if (output.length <= MAX_OUTPUT_CHARS) return output;
  const cut = output.slice(-MAX_OUTPUT_CHARS);
  const newline = cut.indexOf('\n');
  return newline >= 0 && newline < 200 ? cut.slice(newline + 1) : cut;
}

const RESULT_TEXT: Record<TestResult, string> = {
  pass: 'Passed',
  fail: 'Failed',
  running: 'Running',
  none: 'No test yet',
};

export function testOutputModel(
  agent: Pick<AgentState, 'config' | 'lastTest' | 'label' | 'activeTool'>,
  now: number,
): TestOutputModel {
  const result = trafficLightState(agent);
  const test = agent.lastTest;
  return {
    agentId: agent.config.id,
    name: agent.config.name,
    color: agent.config.color,
    result,
    resultText: RESULT_TEXT[result],
    command: test?.command ?? null,
    ago: test ? agoText(test.ts, now) : null,
    output: lastOutput(test?.output),
  };
}
