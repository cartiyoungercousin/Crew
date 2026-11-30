// The one answer gate of this window (shared/answerGate.ts says why)

import { useSyncExternalStore } from 'react';
import { AnswerGate } from '@shared/answerGate';

export const windowAnswerGate = new AnswerGate();

export function useAnswersSettling(gate: AnswerGate = windowAnswerGate): boolean {
  return useSyncExternalStore(gate.subscribe, gate.getSnapshot, gate.getSnapshot);
}
