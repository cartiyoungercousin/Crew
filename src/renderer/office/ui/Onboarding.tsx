import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FolderOpen } from 'lucide-react';
import { formatAccelerator } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { settingsStore } from '../../shared/settingsStore';
import { useAppState } from '../../shared/useAppState';
import { useSetting } from '../../shared/useSettings';
import { OnboardingAvatarRow } from './OnboardingAvatarRow';
import { KeyCaps } from './OnboardingVisuals';
import { OnboardingProjectOption } from './OnboardingProjectOption';
import { cliReady, useCliRecheck } from './CliSetupCard';
import { OptionalTerminalStep, SetupDoneNote, SetupFirst, useSetupGate } from './OnboardingSetup';
import { ErrorNote } from './ErrorNote';
import { keyLabel } from './hotkeys';
import { Modal } from './Modal';
import {
  ownAgentCount,
  shouldAutoShowOnboarding,
  shouldMarkCompleted,
  stepCaption,
  stepsFor,
  type OnboardingStep,
} from './onboardingLogic';
import { closeOnboarding, openOnboarding, useOnboardingOpen } from './onboardingState';
import { offerProMode } from './ProOffer';
import { Presence } from './Presence';
import { ConnectWork, type Connected } from './connect/ConnectWork';
import { connectedLine } from './connect/connectLogic';
import { useFolderDrop } from './connect/useFolderDrop';
import { useOpenFolder } from './connect/useOpenFolder';
import { HooksPreviewDialog } from './rooms/HooksPreviewDialog';
import './onboarding.css';

export function OnboardingHost({ onOpenRoom }: { onOpenRoom: (roomId: string) => void }) {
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
      .catch((e) => console.warn('[crew] could not check whether to show the welcome', e));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Presence show={open} panel>
      {open && <OnboardingModal onOpenRoom={onOpenRoom} />}
    </Presence>
  );
}

function finish(): void {
  void settingsStore.set('onboarding.completed', true);
  closeOnboarding();
  offerProMode();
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
  // One tree for both states
  return (
    <div className="onb-body" data-testid="onboarding-connect" data-dropping={dropping}>
      <p className="onb-lead">See your AI coding agents at work, without switching windows.</p>
      {!setup.needed && setup.justPassed && <SetupDoneNote />}
      <ConnectWork
        onConnected={onConnected}
        onSetupHooks={onSetupHooks}
        onLoaded={onLoaded}
        disabled={opener.busy}
        showHooksLine={false}
      />
      {setup.needed ? <SetupFirst /> : <OptionalTerminalStep />}
      {opener.error && <ErrorNote error={opener.error} />}
      {!setup.needed && (
        <p className="onb-fine">
          Or drop a folder anywhere on this window. Crew never calls an AI itself.
        </p>
      )}
    </div>
  );
}

function ReadyStep({ connected }: { connected: Connected | null }) {
  const appState = useAppState();
  const hotkey = appState?.hotkey ?? null;
  const [talkKey] = useSetting('voice.pttHotkey');
  const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  const talkCap = keyLabel(talkKey).split(' (')[0] ?? talkKey;
  const status = appState?.cliStatus ?? null;

  return (
    <div className="onb-body" data-testid="onboarding-ready">
      <p className="onb-lead" data-testid="onboarding-connected">
        {connected ? connectedLine(connected.names) : 'That is everything.'} Pick how you look in
        the office.
      </p>
      <OnboardingAvatarRow />
      <div className="onb-keys" data-testid="onboarding-keys">
        <div className="onb-key-tile">
          <KeyCaps
            formatted={hotkey ? formatAccelerator(hotkey.accelerator, mac) : '…'}
            testId="onboarding-overlay-key"
            mac={mac}
          />
          <span className="onb-key-label">Show/hide buddies</span>
          {hotkey && !hotkey.registered && (
            <span className="onb-key-note" data-testid="onboarding-overlay-key-note">
              In use by another app
            </span>
          )}
        </div>
        <div className="onb-key-tile">
          {/* one key, one cap: the Mac split (one cap per glyph) turned F9 into "F" "9" and ControlRight into twelve caps */}
          <KeyCaps formatted={talkCap} testId="onboarding-talk-key" mac={false} />
          <span className="onb-key-label">Hold to talk</span>
        </div>
      </div>
      {status !== null && !cliReady(status) && (
        <p className="onb-fine" data-testid="onboarding-cli-note">
          Claude Code is not set up here yet. Crew still shows your sessions; to start new work from
          Crew, check Settings, Claude Code.
        </p>
      )}
    </div>
  );
}

function OnboardingModal({ onOpenRoom }: { onOpenRoom: (roomId: string) => void }) {
  const [steps] = useState(stepsFor);
  const [step, setStep] = useState<OnboardingStep>('connect');
  const [connected, setConnected] = useState<Connected | null>(null);
  const [hooksOpen, setHooksOpen] = useState(false);
  const [foundCount, setFoundCount] = useState<number | null>(null);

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
  // while the required steps are open, the folder buttons are secondary and "Check again" is the
  // main button
  const nothing = foundCount === 0 && !setup.needed;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step !== 'ready') return;
    finish();
    const first = connected?.roomIds[0];
    if (first) onOpenRoom(first);
  };

  const firstName = connected?.names[0];
  const primary =
    connected && connected.names.length === 1 && firstName
      ? `Open ${firstName}`
      : 'Open the office';

  return (
    <>
      <Modal
        title={step === 'connect' ? 'Connect your work' : 'You’re all set'}
        subtitle={stepCaption(steps, step)}
        onClose={finish}
        onSubmit={submit}
        className="onboarding"
        footer={
          step === 'connect' ? (
            <>
              <button type="button" className="ghost onb-skip" onClick={finish}>
                Skip
              </button>
              <OnboardingProjectOption />
              <button
                type="button"
                className={nothing ? 'onb-way' : 'secondary onb-way'}
                disabled={opener.busy}
                onClick={() => void opener.pick()}
                data-testid="onboarding-open-folder"
              >
                <Icon icon={FolderOpen} />
                {opener.busy ? 'Opening…' : 'Open an existing folder'}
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
            <button type="submit">{primary}</button>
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
        {step === 'ready' && <ReadyStep connected={connected} />}
      </Modal>
      {/* beside the dialog, not inside it: a dialog inside a dialog would be positioned by the outer one */}
      <Presence show={hooksOpen}>
        {hooksOpen && <HooksPreviewDialog onClose={() => setHooksOpen(false)} />}
      </Presence>
    </>
  );
}
