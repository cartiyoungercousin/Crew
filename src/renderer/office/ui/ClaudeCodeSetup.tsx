import { useCallback, useEffect, useState } from 'react';
import { Check, Circle, Minus } from 'lucide-react';
import type { ExternalHooksStatus } from '@shared/external';
import {
  buildSetupChecklist,
  requiredSteps,
  setupReady,
  setupSummary,
  type SetupState,
  type SetupStep,
} from '@shared/setupChecklist';
import { Icon } from '../../shared/theme/Icon';
import { useAppState } from '../../shared/useAppState';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { useCliRecheck } from './CliSetupCard';
import { ErrorNote } from './ErrorNote';
import { PathText } from './PathText';
import { Presence } from './Presence';
import { HooksPreviewDialog } from './rooms/HooksPreviewDialog';

const platformName = (): string => {
  const p = typeof navigator === 'undefined' ? '' : navigator.platform;
  return /Win/i.test(p) ? 'win32' : /Mac/i.test(p) ? 'darwin' : 'linux';
};

function useHooksStatus(): { hooks: ExternalHooksStatus | null; refresh: () => void } {
  const [hooks, setHooks] = useState<ExternalHooksStatus | null>(null);
  const refresh = useCallback(() => {
    window.crew
      .externalHooksStatus()
      .then(setHooks)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    let cancelled = false;
    window.crew
      .externalHooksStatus()
      .then((first) => !cancelled && setHooks(first))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return { hooks, refresh };
}

const STATE_LABEL: Record<SetupState, string> = {
  ok: 'Done',
  todo: 'Needs you',
  checking: 'Checking',
  optional: 'Optional',
  blocked: 'Waiting',
};

function Mark({ state }: { state: SetupState }) {
  return (
    <span className="cc-mark" data-state={state} aria-label={STATE_LABEL[state]} role="img">
      {state === 'ok' ? (
        <Icon icon={Check} size={12} stroke={3} />
      ) : state === 'optional' || state === 'blocked' ? (
        <Icon icon={Minus} size={12} stroke={3} />
      ) : state === 'todo' ? (
        <Icon icon={Circle} size={8} stroke={4} />
      ) : null}
    </span>
  );
}

export function SetupChecklist({
  embedded = false,
  show = 'all',
}: {
  embedded?: boolean;
  // 'required' = only found and signed in (first run)
  show?: 'all' | 'required' | 'hooks';
}) {
  const appState = useAppState();
  const cli = appState?.cliStatus ?? null;
  const { hooks, refresh } = useHooksStatus();
  const { checking, error, recheck } = useCliRecheck();
  const [preview, setPreview] = useState(false);
  const allSteps = buildSetupChecklist({
    cli,
    hooks,
    platform: platformName(),
    engines: appState?.engines ?? {},
  });
  const ready = setupReady(allSteps);
  const steps =
    show === 'required'
      ? requiredSteps(allSteps)
      : show === 'hooks'
        ? allSteps.filter((s) => s.id === 'hooks')
        : allSteps;

  const again = () => {
    recheck();
    refresh();
  };

  return (
    <div
      className="cc"
      data-embedded={embedded}
      data-ready={ready}
      data-show={show}
      data-testid="setup-checklist"
    >
      {show !== 'hooks' && (
        <div className="cc-head">
          <span className="cc-summary" role="status" data-testid="setup-summary">
            {setupSummary(allSteps)}
          </span>
          {show === 'all' && (
            <button
              type="button"
              className="secondary compact"
              onClick={again}
              disabled={checking}
              data-testid="setup-recheck"
            >
              {checking ? 'Checking…' : 'Re-check'}
            </button>
          )}
        </div>
      )}
      <ul className="cc-steps">
        {steps.map((step) => (
          <Step
            key={step.id}
            step={step}
            onHooks={() => setPreview(true)}
            // first run has its own Check again in the footer, so the steps do not repeat it
            onRecheck={show === 'required' ? undefined : again}
          />
        ))}
      </ul>
      {cli?.path && cli.installed && (
        <p className="cc-found muted small">
          Found at <PathText path={cli.path} mode="middle" max={46} />
        </p>
      )}
      {error && <ErrorNote error={error} />}
      <Presence show={preview} panel>
        {preview && (
          <HooksPreviewDialog
            onClose={() => {
              setPreview(false);
              refresh();
            }}
          />
        )}
      </Presence>
    </div>
  );
}

function Step({
  step,
  onHooks,
  onRecheck,
}: {
  step: SetupStep;
  onHooks: () => void;
  onRecheck?: () => void;
}) {
  const fix = step.fix;
  return (
    <li className="cc-step" data-state={step.state} data-step={step.id}>
      <Mark state={step.state} />
      <div className="cc-step-main">
        <div className="cc-step-line">
          <span className="cc-step-title">{step.title}</span>
          <span className="cc-step-detail">{step.detail}</span>
        </div>
        {fix && (
          <div className="cc-fix">
            <p className="cc-fix-text">{fix.text}</p>
            {fix.command && (
              <PathText
                path={fix.command}
                mode="full"
                copy
                copyLabel="Copy the command"
                className="cc-command"
              />
            )}
            {fix.note && <p className="cc-fix-text cc-fix-note">{fix.note}</p>}
            {fix.noteCommand && (
              <PathText
                path={fix.noteCommand}
                mode="full"
                copy
                copyLabel="Copy the command"
                className="cc-command"
              />
            )}
            {fix.action && (
              <div className="cc-fix-actions">
                {fix.action === 'hooks' && (
                  <button type="button" className="secondary compact" onClick={onHooks}>
                    Preview and install…
                  </button>
                )}
                {fix.action === 'recheck' && onRecheck && (
                  <button type="button" className="secondary compact" onClick={onRecheck}>
                    Check again
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {step.checked && (
          <details className="cc-checked" data-testid="setup-checked">
            <summary>Show what Crew checked</summary>
            <p className="cc-checked-note">
              Crew looked in these places, in this order. The same list is in Crew’s log file.
            </p>
            <ul>
              {step.checked.map((c, i) => (
                <li key={i} data-found={c.found}>
                  <span className="cc-checked-place">{c.place}</span>
                  <span className="cc-checked-result">{c.found ? 'found' : 'nothing there'}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

/** Settings > Claude Code */
export function ClaudeCodeSettings() {
  const [allowApiKey, setAllowApiKey] = useSetting('agents.allowApiKey');
  return (
    <section className="setting-block" data-testid="claude-code-section">
      <h3 className="setting-title">AI engines</h3>
      <SetupChecklist />
      <label
        className="switch-row"
        data-testid="allow-api-key"
        {...tip(
          'Off: Claude Code agents use your Claude sign-in, even if an API key, an auth token, Amazon Bedrock or Google Vertex is set up in the environment of this computer. On: if one is set up, Claude Code may use it instead, and usage is billed there. Takes effect on the next turn. Codex is not affected: Crew never removes its keys.',
          { side: 'left' },
        )}
      >
        <span>
          <strong>Let agents use my API key</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={allowApiKey}
          onChange={(e) => setAllowApiKey(e.target.checked)}
        />
      </label>
    </section>
  );
}
