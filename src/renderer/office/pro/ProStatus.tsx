import { ENGINES, ENGINE_INFO, engineReadyIn } from '@shared/engines';
import { isExternalAgent } from '@shared/agent';
import { dashStatusOf } from '@shared/dashboard';
import { formatAccelerator } from '../../shared/copy';
import { useAgents } from '../../shared/useAgents';
import { useAppState } from '../../shared/useAppState';
import { useQueue, waitingCount } from '../../shared/queueStore';
import { useRooms } from '../../shared/roomStores';

export function ProStatusPopover({ onClose }: { onClose: () => void }) {
  const state = useAppState();
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  if (!state) return null;
  const cli = state.cliStatus;
  return (
    <section
      className="pro-pop pro-status-pop"
      role="dialog"
      aria-label="Status"
      data-testid="pro-status-pop"
    >
      <header className="pro-pop-head">
        <h2>System status</h2>
        <button type="button" className="ghost compact" onClick={onClose}>
          Close
        </button>
      </header>
      <dl className="pro-rows">
        <div>
          <dt>Turns you started</dt>
          <dd>{state.usage.userTurns}</dd>
        </div>
        {ENGINES.map((engine) => {
          const ready = engineReadyIn(state, engine);
          const known =
            engine === 'claude-cli' ? cli !== null : state.engines?.[engine] !== undefined;
          return (
            <div key={engine}>
              <dt>{ENGINE_INFO[engine].label}</dt>
              <dd className={ready ? 'ok' : known ? 'bad' : ''}>
                {ready ? 'Ready' : known ? 'Needs setup' : 'Checking'}
                {engine === 'claude-cli' && cli?.version ? ` (${cli.version})` : ''}
              </dd>
            </div>
          );
        })}
        <div>
          <dt>Strip hotkey</dt>
          <dd>
            <kbd>{formatAccelerator(state.hotkey.accelerator, isMac)}</kbd>{' '}
            <span className={state.hotkey.registered ? 'ok' : 'bad'}>
              {state.hotkey.registered ? 'ready' : 'taken'}
            </span>
          </dd>
        </div>
        <div>
          <dt>Database</dt>
          <dd>
            {state.sqlite.driver}, v{state.sqlite.schemaVersion}
          </dd>
        </div>
      </dl>
      {state.sqlite.error && (
        <p className="bad small">The database had a problem. Restart Crew to retry.</p>
      )}
    </section>
  );
}

export function ProStatusLine() {
  const agents = useAgents();
  const state = useAppState();
  const queue = useQueue();
  const rooms = useRooms();
  const own = agents.filter((a) => !isExternalAgent(a));
  const working = agents.filter((a) => {
    const s = dashStatusOf(a);
    return s === 'working' || s === 'thinking';
  }).length;
  const queued = queue.agents.reduce((n, a) => n + waitingCount(a), 0);
  const calls = state?.usage.appInitiatedCalls ?? 0;
  return (
    <footer className="pro-statusline" aria-label="Summary" data-testid="pro-statusline">
      <span>
        Agents <b>{own.length}</b>
        {agents.length > own.length ? ` + ${agents.length - own.length} terminal` : ''}
      </span>
      <span>
        Working <b>{working}</b>
      </span>
      <span>
        Queued <b>{queued}</b>
      </span>
      <span>
        Projects <b>{rooms.length}</b>
      </span>
      <span className="pro-spacer" />
      <span
        className={calls === 0 ? 'ok' : 'bad'}
        title="Crew never asks an AI anything on its own. Agents only run when you send a message."
      >
        AI calls by Crew: {calls}
      </span>
    </footer>
  );
}
