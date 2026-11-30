import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatAccelerator } from '../../shared/copy';
import { settingsStore } from '../../shared/settingsStore';
import { useAppState } from '../../shared/useAppState';
import { cliReady, useCliRecheck } from '../ui/CliSetupCard';
import {
  OptionalTerminalStep,
  SetupDoneNote,
  SetupFirst,
  useSetupGate,
} from '../ui/OnboardingSetup';
import { ConnectWork, type Connected } from '../ui/connect/ConnectWork';
import { connectedLine } from '../ui/connect/connectLogic';
import { useFolderDrop } from '../ui/connect/useFolderDrop';
import { useOpenFolder } from '../ui/connect/useOpenFolder';
import { ErrorNote } from '../ui/ErrorNote';
import { Modal } from '../ui/Modal';
import { OnboardingProjectOption } from '../ui/OnboardingProjectOption';
import {
  ownAgentCount,
  shouldAutoShowOnboarding,
  shouldMarkCompleted,
  stepCaption,
  stepsFor,
  type OnboardingStep,
} from '../ui/onboardingLogic';
import { closeOnboarding, openOnboarding, useOnboardingOpen } from '../ui/onboardingState';
import { Presence } from '../ui/Presence';
import { HooksPreviewDialog } from '../ui/rooms/HooksPreviewDialog';
import '../ui/onboarding.css';

export function ProOnboardingHost({ onOpenRoom }: { onOpenRoom: (roomId: string) => void }) {
  const open = useOnboardingOpen();
  useEffect(() => {
    let cancelled = false;
    Promise.all([window.crew.getSettings(), window.crew.listAgents()])
      .then(([settings, agents]) => {
        if (cancelled) return;
        const input = {
          completed: settings['onboarding.completed'],
          ownAgents: ownAgentCount(agents),
        };
        if (shouldAutoShowOnboarding(input)) openOnboarding();
        else if (shouldMarkCompleted(input)) void settingsStore.set('onboarding.completed', true);
      })
      .catch((e) => console.warn('[crew] could not check whether to show the setup', e));
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <Presence show={open} panel>
      {open && <SetupDialog onOpenRoom={onOpenRoom} />}
    </Presence>
  );
}

function finish(): void {
  void settingsStore.set('onboarding.completed', true);
  closeOnboarding();
}

function ConnectStep({
  onConnected,
  onSetupHooks,
  onLoaded,
  opener,
  dropping,
  setup,
}: {
  onConnected: (connected: Connected) => void;
  onSetupHooks: () => void;
  onLoaded: (count: number) => void;
  opener: ReturnType<typeof useOpenFolder>;
  dropping: boolean;
  setup: { needed: boolean; justPassed: boolean };
}) {
  if (setup.needed) {
    return (
      <div className="onb-body" data-testid="onboarding-connect" data-dropping={dropping}>
        <SetupFirst />
        {opener.error && <ErrorNote error={opener.error} />}
      </div>
    );
  }
  return (
    <div className="onb-body" data-testid="onboarding-connect" data-dropping={dropping}>
      {setup.justPassed && <SetupDoneNote />}
      <ConnectWork
        variant="pro"
        onConnected={onConnected}
        onSetupHooks={onSetupHooks}
        onLoaded={onLoaded}
        disabled={opener.busy}
        showHooksLine={false}
      />
      <OptionalTerminalStep />
      {opener.error && <ErrorNote error={opener.error} />}
      <p className="onb-fine">You can also drop a folder on this window.</p>
    </div>
  );
}

function SetupDialog({ onOpenRoom }: { onOpenRoom: (roomId: string) => void }) {
  const status = useAppState()?.cliStatus ?? null;
  const [steps] = useState(stepsFor);
  const [step, setStep] = useState<OnboardingStep>('connect');
  const [connected, setConnected] = useState<Connected | null>(null);
  const [hooksOpen, setHooksOpen] = useState(false);
  const [foundCount, setFoundCount] = useState<number | null>(null);
  const hotkey = useAppState()?.hotkey ?? null;
  const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

  const onConnected = useCallback((c: Connected) => {
    setConnected(c);
    setStep('ready');
  }, []);

  const opener = useOpenFolder(onConnected);
  const dropping = useFolderDrop(
    step === 'connect' && !opener.busy,
    (path) => void opener.openPath(path),
  );
  const setup = useSetupGate();
  const cliCheck = useCliRecheck();
  const nothing = foundCount === 0 && !setup.needed;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step !== 'ready') return;
    finish();
    const first = connected?.roomIds[0];
    if (first) onOpenRoom(first);
  };

  return (
    <>
      <Modal
        title={step === 'connect' ? 'Connect your work' : 'Ready'}
        subtitle={stepCaption(steps, step)}
        onClose={finish}
        onSubmit={submit}
        className="onboarding pro-setup"
        footer={
          step === 'connect' ? (
            <>
              <button type="button" className="ghost onb-skip" onClick={finish}>
                Skip setup
              </button>
              <OnboardingProjectOption />
              <button
                type="button"
                className={nothing ? 'onb-way' : 'secondary onb-way'}
                disabled={opener.busy}
                onClick={() => void opener.pick()}
                data-testid="onboarding-open-folder"
              >
                {opener.busy ? 'Opening' : 'Open an existing folder'}
              </button>
              {setup.needed && (
                <button
                  type="button"
                  onClick={cliCheck.recheck}
                  disabled={cliCheck.checking}
                  data-testid="onboarding-recheck"
                >
                  {cliCheck.checking ? 'Checking…' : 'Check again'}
                </button>
              )}
            </>
          ) : (
            <button type="submit">{connected ? 'Open project' : 'Done'}</button>
          )
        }
      >
        {step === 'connect' && (
          <ConnectStep
            onConnected={onConnected}
            onSetupHooks={() => setHooksOpen(true)}
            onLoaded={setFoundCount}
            opener={opener}
            dropping={dropping}
            setup={setup}
          />
        )}
        {step === 'ready' && (
          <div className="onb-body" data-testid="onboarding-ready">
            <p className="onb-lead" data-testid="onboarding-connected">
              {connected ? connectedLine(connected.names) : 'Setup is complete.'}
            </p>
            <dl className="pro-rows">
              <div>
                <dt>New project</dt>
                <dd>
                  <kbd>{formatAccelerator('CommandOrControl+N', mac)}</kbd>
                </dd>
              </div>
              <div>
                <dt>Projects</dt>
                <dd>
                  <kbd>{formatAccelerator('CommandOrControl+K', mac)}</kbd>
                </dd>
              </div>
              <div>
                <dt>Commands</dt>
                <dd>
                  <kbd>{formatAccelerator('CommandOrControl+Shift+P', mac)}</kbd>
                </dd>
              </div>
              <div>
                <dt>Status strip</dt>
                <dd>
                  <kbd>{hotkey ? formatAccelerator(hotkey.accelerator, mac) : '…'}</kbd>
                </dd>
              </div>
            </dl>
            {status !== null && !cliReady(status) && (
              <p className="onb-fine" data-testid="onboarding-cli-note">
                Claude Code is not set up here yet. Sessions you run in a terminal are still shown;
                to start work from Crew, check Settings, Claude Code.
              </p>
            )}
          </div>
        )}
      </Modal>
      <Presence show={hooksOpen}>
        {hooksOpen && <HooksPreviewDialog onClose={() => setHooksOpen(false)} />}
      </Presence>
    </>
  );
}
