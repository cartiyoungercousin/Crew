import { useState } from 'react';
import type { HandoffResult } from '@shared/sessionHandoff';
import { copyText } from '../../../shared/copyText';
import { errorMessage } from '../format';

export interface HandoffOutcome {
  note: string | null;
  problem: { error: string; canCopy: boolean } | null;
}

export function useHandoffRun() {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<HandoffOutcome>({ note: null, problem: null });

  const run = async (act: () => Promise<HandoffResult>, copy = false): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setOutcome({ note: null, problem: null });
    try {
      const result = await act();
      if (!result.ok) {
        setOutcome({
          note: null,
          problem: { error: result.error, canCopy: result.canCopy === true },
        });
        return false;
      }
      if (copy && result.command) {
        const copied = await copyText(result.command);
        setOutcome({
          note: copied
            ? (result.note ?? 'Copied.')
            : `Could not copy it. Run this in a terminal: ${result.command}`,
          problem: null,
        });
      } else {
        setOutcome({ note: result.note ?? null, problem: null });
      }
      return true;
    } catch (error) {
      setOutcome({ note: null, problem: { error: errorMessage(error), canCopy: false } });
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Show a calm note without asking main (the reason an action is not offered right now) */
  const say = (note: string | null) => setOutcome({ note, problem: null });
  const clearProblem = (note: string | null = null) => setOutcome({ note, problem: null });

  return { busy, ...outcome, run, say, clearProblem };
}
