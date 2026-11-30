import { useEffect, useState, type ReactNode } from 'react';
import { isProMode, rt } from '../../shared/uiModeBoot';
import { createPortal } from 'react-dom';
import { getLocalVoices, onVoicesChanged, testVoice } from '../voice/narrationPlayer';
import { type AgentState, type PermissionProfile } from '@shared/agent';
import { describeAlwaysAllowKey } from '@shared/approvalText';
import { claudeAppModeNote } from '@shared/claudeModes';
import { ENGINE_INFO, defaultProfileFor, effortsFor, isEngine, profileText } from '@shared/engines';
import { useAppState } from '../../shared/useAppState';
import { EngineHint, EngineSelect } from './EngineFields';
import { effectiveEffort, effortName } from '@shared/chatOptions';
import { modelChipParts, modelDescription } from '@shared/models';
import type { AgentSettingsPatch } from '@shared/ipc';
import { tip } from '../../shared/theme/TooltipHost';
import { ErrorNote } from './ErrorNote';
import { IdentityFields } from './IdentityFields';
import { errorMessage } from './format';
import { PathText } from './PathText';
import { Presence } from './Presence';
import { RewindDialog } from './RewindDialog';
import { restorePoints, rewindBlockedReason } from './rewindText';
import { MoveToRoomDialog } from './rooms/MoveToRoomDialog';
import { SaveTemplateDialog } from './rooms/SaveTemplateDialog';
import { roomOfAgent } from '@shared/rooms';
import { useRooms } from '../../shared/roomStores';
import { Select } from './Select';
import { Tip } from './Tip';
import { useSnapshots } from './useSnapshots';
import { WorktreeSection } from './WorktreeSection';

interface Props {
  agent: AgentState;
  open: boolean;
  onRemoved?: () => void;
  /** Extra settings rendered at the top of the body (the character picker) */
  characterSlot?: ReactNode;
  /** Where the settings sheet is drawn: over the message list (the chat panel's body) */
  sheetHost?: HTMLElement | null;
}

// What an agent is allowed to do, in two words, with the long version in a tooltip.
export function PermissionLabel({ agent }: { agent: AgentState }) {
  const { adapter, permissionProfile } = agent.config;
  if (adapter === 'mock') {
    return (
      <span {...tip('A scripted practice agent: no AI, and it never touches your files.')}>
        Practice
      </span>
    );
  }
  if (isEngine(adapter) && !ENGINE_INFO[adapter].approvalsInCrew) {
    const text = profileText(adapter, permissionProfile);
    return <span {...tip(`${text.note} ${ENGINE_INFO[adapter].approvalNote}`)}>{text.name}</span>;
  }
  const words: Record<PermissionProfile, { name: string; long: string }> = {
    ask: {
      name: 'Asks first',
      long: 'Reads files in its project folder freely. Asks you before editing files, running commands, using the web or touching anything outside the folder.',
    },
    read_only: {
      name: 'Read-only',
      long: 'Can only read and search files in its project folder. Never edits, runs commands or uses the web.',
    },
    plan: {
      name: 'Plan',
      long: 'Plan mode: reads and searches its project folder and answers with a plan. Changes nothing until you switch to another mode.',
    },
    accept_edits: {
      name: 'Accept edits',
      long: 'Edits files in its project folder without asking. Asks before commands, the web and anything risky or outside the folder.',
    },
    auto: {
      name: 'Auto',
      long: 'Edits files and runs commands in its folder without asking, including its programs and scripts (Crew cannot see inside a script). Asks before what it recognises as risky: deletes, git push, installs, deploys, changes on GitHub, network commands, the web and anything outside the folder.',
    },
  };
  const text = words[permissionProfile] ?? words.read_only;
  return (
    <span
      data-testid="permission-label"
      data-profile={permissionProfile}
      {...tip(`${text.long} ${claudeAppModeNote(permissionProfile)}`)}
    >
      {text.name}
    </span>
  );
}

/** The agent's settings sheet (slides over the messages): who, engine, model, permissions, folder */
export function AgentSettings({ agent, open, onRemoved, characterSlot, sheetHost }: Props) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const rooms = useRooms();
  const currentRoom = rooms.find((r) => r.id === roomOfAgent(agent, rooms)) ?? null;
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [always, setAlways] = useState<string[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  const [voices, setVoices] = useState<string[]>(() => getLocalVoices().map((v) => v.name));
  useEffect(() => {
    const update = () => setVoices(getLocalVoices().map((v) => v.name));
    return onVoicesChanged(update);
  }, []);

  const id = agent.config.id;
  const { adapter, model, workspacePath } = agent.config;
  const real = isEngine(adapter);
  // Only Claude Code's tool calls can be held for the user's yes, so only it has "always allowed"
  // rules.
  const crewApprovals = adapter === 'claude-cli';
  const appState = useAppState();
  const locked = agent.busy;
  // Rewind: only offered while there is a restore point to go back to (the dialog opens from the
  // button)
  const [rewindOpen, setRewindOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const snapshots = useSnapshots(id, open);
  const rewindWhyNot = rewindBlockedReason({
    busy: agent.busy,
    adapter,
    restorable: restorePoints(snapshots, []).length,
  });

  const apply = async (patch: AgentSettingsPatch): Promise<boolean> => {
    setError(null);
    setNote(null);
    try {
      const result = await window.crew.updateAgent(id, patch);
      if (!result.ok) setError(result.error);
      return result.ok;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  };

  // The "always allowed in this workspace" rules.
  useEffect(() => {
    if (!open || !crewApprovals) return;
    let cancelled = false;
    window.crew
      .listAlwaysAllow(id)
      .then((keys) => {
        if (!cancelled) setAlways(keys);
      })
      .catch(() => {
        if (!cancelled) setAlways([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    crewApprovals,
    id,
    workspacePath,
    agent.busy,
    agent.pendingApprovals.length,
    reloadTick,
  ]);

  const revoke = async (key: string) => {
    setError(null);
    try {
      const result = await window.crew.revokeAlwaysAllow(id, key);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
    setReloadTick((n) => n + 1);
  };

  const changeWorkspace = async () => {
    setError(null);
    try {
      const picked = await window.crew.pickWorkspaceFolder();
      if (picked) {
        if (await apply({ workspacePath: picked }))
          setNote('Folder changed. The next message starts a fresh session.');
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const tryVoice = () => {
    setError(null);
    const result = testVoice(agent.config.voice);
    if (result.ok) setNote('Speaking a test sentence…');
    else if (result.reason === 'muted') setNote('Sound is muted in Settings.');
    else if (result.reason === 'volume') setNote('The voice volume is at zero.');
    else setError('No local voice is installed on this computer.');
  };

  const removeAgent = async () => {
    setError(null);
    setNote(null);
    try {
      const result = await window.crew.removeAgent(id);
      if (result.ok) {
        onRemoved?.();
      } else {
        setError(result.error);
        setConfirmRemove(false);
      }
    } catch (e) {
      setError(errorMessage(e));
      setConfirmRemove(false);
    }
  };

  const newSession = async () => {
    setError(null);
    setNote(null);
    try {
      const result = await window.crew.newSession(id);
      if (result.ok) setNote('Done. The next message starts fresh.');
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (!sheetHost) return null;
  const sheet = createPortal(
    <div className="settings-sheet" data-open={open} inert={!open} id={`settings-${id}`}>
      <div className="settings-body">
        {locked && (
          <p className="faint small">Settings are locked while {agent.config.name} is working.</p>
        )}

        <IdentityFields agent={agent} />

        {characterSlot}

        <div className="setting-block">
          <h3 className="setting-title">Engine</h3>
          <div className="setting-row">
            <span className="setting-label">Runs on</span>
            <fieldset className="engine-field" disabled={locked}>
              <EngineSelect
                value={adapter}
                state={appState}
                onChange={(next) => {
                  if (next === adapter) return;
                  // a new engine starts on its own default model and its safest sensible
                  // permissions
                  void apply({
                    adapter: next,
                    model: null,
                    effort: null,
                    permissionProfile: defaultProfileFor(next),
                  }).then(
                    (ok) =>
                      ok && setNote('Engine changed. The next message starts a fresh session.'),
                  );
                }}
              />
            </fieldset>
          </div>
          {real && (
            <p className="small muted engine-setup-note">
              <EngineHint adapter={adapter} state={appState} />
            </p>
          )}
          <div
            className="setting-row voice-row"
            data-testid="voice-picker"
            {...tip('Only voices built into this computer are listed. Nothing is sent online.', {
              side: 'left',
            })}
          >
            <span className="setting-label">Voice</span>
            <div className="workspace-line">
              <Select
                value={agent.config.voice ?? ''}
                aria-label="Voice"
                onChange={(e) =>
                  void apply({ voice: e.target.value === '' ? null : e.target.value })
                }
              >
                <option value="">Default</option>
                {voices.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                {agent.config.voice !== null && !voices.includes(agent.config.voice) && (
                  <option value={agent.config.voice}>{agent.config.voice} (not installed)</option>
                )}
              </Select>
              <button type="button" className="secondary compact" onClick={tryVoice}>
                Test
              </button>
            </div>
          </div>
        </div>

        <div className="setting-block" data-testid="chat-box-choices">
          <h3 className="setting-title">Model and permissions</h3>
          {real && (
            <div className="setting-row">
              <span className="setting-label">Model</span>
              <span {...tip(modelDescription(model, ENGINE_INFO[adapter].label))}>
                {modelChipParts(model, agent.model, { short: true }).main}
              </span>
            </div>
          )}
          {real && effortsFor(adapter).length > 0 && (
            <div className="setting-row">
              <span className="setting-label">Effort</span>
              <span>{effortName(effectiveEffort(adapter, agent.config.effort))}</span>
            </div>
          )}
          <div className="setting-row">
            <span className="setting-label">Permissions</span>
            <PermissionLabel agent={agent} />
          </div>
          {real && (
            <p className="faint small">
              Change these with the Model, Effort and Permissions buttons above the message box.
              They apply from the next message.
            </p>
          )}
        </div>

        {crewApprovals && (
          <div className="setting-block">
            <h3 className="setting-title">Always allowed here</h3>
            {always.length === 0 ? (
              <p className="faint small">Nothing yet.</p>
            ) : (
              <ul className="always-list">
                {always.map((key) => (
                  <li key={key}>
                    <span {...tip(key)}>{describeAlwaysAllowKey(key)}</span>
                    <button
                      type="button"
                      className="secondary compact"
                      onClick={() => void revoke(key)}
                    >
                      Take back
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="setting-block">
          <h3 className="setting-title">Project folder</h3>
          <div className="workspace-line">
            <PathText path={workspacePath} mode="short" copy />
            <button
              type="button"
              className="secondary compact"
              disabled={locked}
              onClick={() => void changeWorkspace()}
            >
              Choose…
            </button>
          </div>
          {agent.workspaceWarning && (
            <p className="workspace-warning" role="alert">
              {agent.workspaceWarning}
            </p>
          )}
        </div>

        <WorktreeSection agent={agent} open={open} />

        {rooms.length > 1 && (
          <div className="setting-block">
            <h3 className="setting-title">{rt('Room')}</h3>
            <div className="workspace-line">
              <span>{currentRoom?.name ?? rt('No room')}</span>
              <Tip
                text={
                  locked
                    ? 'Stop the current turn first.'
                    : 'Send this agent to another project room. It walks out of the door.'
                }
              >
                <button
                  type="button"
                  className="secondary compact"
                  disabled={locked}
                  onClick={() => setMoveOpen(true)}
                >
                  {rt('Move to room…')}
                </button>
              </Tip>
            </div>
          </div>
        )}

        <div className="setting-actions">
          <Tip text="Forget the conversation so the next message starts fresh.">
            <button
              type="button"
              className="secondary compact"
              disabled={locked || !real}
              onClick={() => void newSession()}
            >
              New session
            </button>
          </Tip>
          <Tip
            text={rewindWhyNot ?? 'Put your project folder back to before one of your messages.'}
          >
            <button
              type="button"
              className="secondary compact"
              disabled={rewindWhyNot !== null}
              onClick={() => setRewindOpen(true)}
            >
              Rewind…
            </button>
          </Tip>
          <Tip text="Keep this agent's role, permissions and model to hire the same kind again.">
            <button
              type="button"
              className="secondary compact"
              onClick={() => setTemplateOpen(true)}
            >
              Save as template…
            </button>
          </Tip>
          {!confirmRemove && (
            <Tip
              text={
                locked
                  ? 'Stop the current turn first.'
                  : isProMode()
                    ? 'Remove this agent from Crew.'
                    : 'Take this agent out of the office.'
              }
            >
              <button
                type="button"
                className="ghost compact remove-link"
                disabled={locked}
                onClick={() => setConfirmRemove(true)}
              >
                Remove agent…
              </button>
            </Tip>
          )}
        </div>
        {confirmRemove && (
          <div className="confirm-box" role="alertdialog" aria-label="Remove agent">
            <strong>
              Remove {agent.config.name} from {isProMode() ? 'Crew' : 'the office'}?
            </strong>
            <p>Its desk and chat go away. Your files stay where they are.</p>
            <PathText path={workspacePath} mode="full" copy />
            <div className="confirm-actions">
              <button type="button" className="danger compact" onClick={() => void removeAgent()}>
                Remove {agent.config.name}
              </button>
              <button
                type="button"
                className="secondary compact"
                onClick={() => setConfirmRemove(false)}
              >
                Keep
              </button>
            </div>
          </div>
        )}

        {note && <p className="muted small">{note}</p>}
        {error && <ErrorNote error={error} agent={agent.config.name} />}
      </div>
    </div>,
    sheetHost,
  );
  return (
    <>
      {sheet}
      {/* The dialog goes to the page itself, so no panel's transform or scroll can trap it. */}
      {createPortal(
        <Presence show={rewindOpen} panel>
          {rewindOpen && <RewindDialog agentId={id} onClose={() => setRewindOpen(false)} />}
        </Presence>,
        document.body,
      )}
      {createPortal(
        <Presence show={moveOpen} panel>
          {moveOpen && <MoveToRoomDialog agent={agent} onClose={() => setMoveOpen(false)} />}
        </Presence>,
        document.body,
      )}
      {createPortal(
        <Presence show={templateOpen} panel>
          {templateOpen && (
            <SaveTemplateDialog agent={agent} onClose={() => setTemplateOpen(false)} />
          )}
        </Presence>,
        document.body,
      )}
    </>
  );
}
