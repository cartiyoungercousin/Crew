import { useEffect, useRef, useState } from 'react';
import { requiredSetupNeeded } from '@shared/setupChecklist';
import { useAppState } from '../../shared/useAppState';
import { SetupChecklist } from './ClaudeCodeSetup';
import { SETUP_DONE_LINE, SETUP_WHY_LINE } from './connect/connectLogic';

export function useSetupGate(): { needed: boolean; justPassed: boolean } {
  const state = useAppState();
  const needed = requiredSetupNeeded(state?.cliStatus ?? null, state?.engines);
  const [sawNeeded, setSawNeeded] = useState(false);
  const seen = useRef(false);
  useEffect(() => {
    if (needed && !seen.current) {
      seen.current = true;
      setSawNeeded(true);
    }
  }, [needed]);
  return { needed, justPassed: sawNeeded && !needed };
}

export function SetupFirst() {
  return (
    <div className="onb-setup onb-optional" data-testid="onboarding-setup">
      <p className="onb-fine onb-setup-why">{SETUP_WHY_LINE}</p>
      <SetupChecklist embedded show="required" />
    </div>
  );
}

/** One quiet line when the steps just passed */
export function SetupDoneNote() {
  return (
    <p className="onb-done" role="status" data-testid="onboarding-setup-done">
      {SETUP_DONE_LINE}
    </p>
  );
}

export function OptionalTerminalStep() {
  return (
    <div className="onb-optional" data-testid="onboarding-optional-hooks">
      <SetupChecklist embedded show="hooks" />
    </div>
  );
}
