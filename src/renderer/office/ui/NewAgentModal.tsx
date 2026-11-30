import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import {
  AGENT_COLORS,
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  type AdapterKind,
  type EffortLevel,
  type PermissionProfile,
} from '@shared/agent';
import {
  defaultProfileFor,
  effortsFor,
  engineReadyIn,
  isEngine,
  lastUsedEngine,
  pickDefaultEngine,
} from '@shared/engines';
import { useAppState } from '../../shared/useAppState';
import { Icon } from '../../shared/theme/Icon';
import {
  EffortField,
  EngineHint,
  EngineSelect,
  ModelField,
  PermissionOptions,
} from './EngineFields';
import { tip } from '../../shared/theme/TooltipHost';
import { findRoomForFolder } from '@shared/rooms';
import { useAgents } from '../../shared/useAgents';
import { useAllTemplates, useCurrentRoom } from '../../shared/roomStores';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { showHireNotice } from './hireNotice';
import { Modal } from './Modal';
import {
  buildNewAgentInput,
  firstFreeColor,
  newAgentMissing,
  sharedFolderNote,
  sharedFolderWith,
} from './newAgentForm';
import { closeNewAgent, useNewAgentOpen } from './newAgentState';
import { PathText } from './PathText';
import { Presence } from './Presence';
import { Select } from './Select';
import { Tip } from './Tip';
import { chooseCharacters } from './rooms/crewCharacters';
import { useOwnBranchChoice, useWorkspaceChoice } from './useWorkspaceChoice';

interface Props {
  onClose: () => void;
  /** Called with the new agent's id after it was created (the office opens its chat) */
  onCreated: (agentId: string) => void;
}

export function NewAgentHost({ onCreated }: { onCreated: (agentId: string) => void }) {
  const open = useNewAgentOpen();
  return (
    <Presence show={open} panel>
      {open && <NewAgentModal onClose={closeNewAgent} onCreated={onCreated} />}
    </Presence>
  );
}

function useLocalVoices(): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
    if (!synth) return;
    const read = () =>
      setNames(
        synth
          .getVoices()
          .filter((v) => v.localService)
          .map((v) => v.name),
      );
    read();
    synth.addEventListener('voiceschanged', read);
    return () => synth.removeEventListener('voiceschanged', read);
  }, []);
  return names;
}

export function NewAgentModal({ onClose, onCreated }: Props) {
  const agents = useAgents();
  const voices = useLocalVoices();
  const templates = useAllTemplates();
  const room = useCurrentRoom();
  const [templateId, setTemplateId] = useState('');
  const nextColor = useMemo(() => firstFreeColor(agents), [agents]);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const appState = useAppState();
  // The engine: the one the user used last if it is set up, else the first one that is (else
  // practice)
  const [adapter, setAdapter] = useState<AdapterKind>(() =>
    pickDefaultEngine((e) => engineReadyIn(appState, e), lastUsedEngine(agents)),
  );
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState<EffortLevel | null>(null);
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>(() =>
    defaultProfileFor(adapter),
  );
  const chooseEngine = (next: AdapterKind) => {
    if (next === adapter) return;
    setAdapter(next);
    setModel('');
    setEffort(null);
    setPermissionProfile(defaultProfileFor(next));
  };
  const [color, setColor] = useState<string | null>(null);
  const [voice, setVoice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** A field's hint shows only once the user has been in it and left it empty */
  const [touched, setTouched] = useState({ name: false, role: false });
  const nameRef = useRef<HTMLInputElement>(null);

  const accent = color ?? nextColor;
  const real = isEngine(adapter);
  // A Claude Code agent works in a folder the user picks; the practice agent shows a placeholder.
  const folder = useWorkspaceChoice(adapter, name);
  // A Claude Code agent works in the room's project by default; the user can still pick another
  // folder.
  const roomFolder = real ? (room?.folder ?? null) : null;
  const chosenWorkspace = folder.chosen ?? roomFolder;
  const workspace = folder.chosen ?? roomFolder ?? folder.shown;
  const ownBranch = useOwnBranchChoice(real, chosenWorkspace, name);
  const branchRow = ownBranch.row;
  const sharedWith = useMemo(
    () => (real ? sharedFolderWith(agents, chosenWorkspace, branchRow.show && ownBranch.on) : []),
    [real, agents, chosenWorkspace, branchRow.show, ownBranch.on],
  );

  useEffect(() => nameRef.current?.focus(), []);

  // Fill the form from a template: name, role, permissions and model; the user can change anything
  // after
  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setName(t.name);
    setRole(t.role);
    setPermissionProfile(t.permissionProfile);
    setModel(t.model ?? '');
  };
  const template = templates.find((x) => x.id === templateId) ?? null;

  // A Claude Code agent works in one of the user's project folders: Hire waits until one is picked.
  const missing = newAgentMissing({ name, role, adapter, chosenWorkspace });
  const valid = missing === null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.createAgent(
        buildNewAgentInput({
          name,
          role,
          color: accent,
          voice,
          adapter,
          model,
          effort,
          permissionProfile,
          chosenWorkspace,
          isolate: ownBranch.isolate,
          ...(room ? { roomId: room.id } : {}),
          characterId: template ? (chooseCharacters([template.character])[0] ?? null) : null,
        }),
      );
      if (result.ok) {
        showHireNotice(result.notice);
        onCreated(result.agent.config.id);
        onClose();
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Hire an agent"
      subtitle="Nothing runs until you message them."
      onClose={onClose}
      busy={busy}
      onSubmit={(e) => void submit(e)}
      className="new-agent"
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <Tip text={missing ?? ''} side="top">
            <button type="submit" disabled={!valid || busy}>
              {busy ? 'Hiring…' : 'Hire'}
            </button>
          </Tip>
        </>
      }
    >
      <div className="field">
        <span className="field-label">Start from</span>
        <Select
          value={templateId}
          onChange={(e) => applyTemplate(e.target.value)}
          aria-label="Template"
        >
          <option value="">Nothing: fill it in myself</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.role} · {t.name}
              {t.builtin ? '' : ' (yours)'}
            </option>
          ))}
        </Select>
        {template?.instructions && <span className="field-hint">{template.instructions}</span>}
      </div>

      <div className="form-grid">
        <label className="field">
          <span className="field-label">Name</span>
          <input
            ref={nameRef}
            type="text"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, name: true }))}
            placeholder="Writer"
            aria-invalid={touched.name && name.trim() === ''}
          />
          {touched.name && name.trim() === '' && (
            <span className="field-hint" data-tone="error">
              Give your agent a name.
            </span>
          )}
        </label>
        <label className="field">
          <span className="field-label">Role</span>
          <input
            type="text"
            value={role}
            maxLength={MAX_ROLE_LENGTH}
            onChange={(e) => setRole(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, role: true }))}
            placeholder="Drafts the docs"
            aria-invalid={touched.role && role.trim() === ''}
          />
          {touched.role && role.trim() === '' && (
            <span className="field-hint" data-tone="error">
              Add a role.
            </span>
          )}
        </label>
      </div>

      <div className="field">
        <span className="field-label">Colour</span>
        <div className="swatches" role="group" aria-label="Accent colour">
          {AGENT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className="swatch"
              style={{ '--swatch': c } as CSSProperties}
              aria-label={`Colour ${c}`}
              aria-pressed={accent === c}
              onClick={() => setColor(c)}
            >
              <Icon icon={Check} size={14} stroke={3} />
            </button>
          ))}
          <label className="swatch custom" {...tip('Pick any colour')}>
            <input
              type="color"
              value={accent}
              onChange={(e) => setColor(e.target.value.toLowerCase())}
              aria-label="Custom colour"
            />
          </label>
        </div>
      </div>

      <div className="form-grid">
        <div className="field">
          <span className="field-label">Engine</span>
          <EngineSelect value={adapter} onChange={chooseEngine} state={appState} />
          <EngineHint adapter={adapter} state={appState} />
        </div>
        <div className="field">
          <span className="field-label">Model</span>
          <ModelField adapter={adapter} value={model} onChange={setModel} />
        </div>
        {effortsFor(adapter).length > 0 && (
          <div className="field">
            <span
              className="field-label"
              {...tip(
                'How hard it thinks before answering. Higher is slower and uses more of your plan.',
              )}
            >
              Effort
            </span>
            <EffortField adapter={adapter} value={effort} onChange={setEffort} />
          </div>
        )}
      </div>

      <PermissionOptions
        adapter={adapter}
        value={permissionProfile}
        onChange={setPermissionProfile}
        name="new-agent-perm"
      />

      <div className="field">
        <span
          className="field-label"
          {...(real
            ? tip(
                'The project this agent works on, like Shop/frontend. Not a temp or scratch folder.',
                { side: 'right' },
              )
            : {})}
        >
          {real ? 'Project folder' : 'Practice folder'}
        </span>
        <div className="workspace-line">
          {workspace ? (
            <PathText path={workspace} mode="short" />
          ) : (
            <span className="faint path-text">{real ? 'Choose a project folder' : '…'}</span>
          )}
          <button type="button" className="secondary compact" onClick={() => void folder.pick()}>
            {real ? 'Choose…' : 'Change…'}
          </button>
          {chosenWorkspace && !real && (
            <button type="button" className="ghost compact" onClick={folder.useDefault}>
              Use default
            </button>
          )}
        </div>
        {real &&
          room &&
          folder.chosen &&
          findRoomForFolder([room], folder.chosen) === undefined && (
            <span className="field-hint" data-tone="warn">
              This is not {room.name}’s project folder. The agent still joins {room.name}, but works
              in the folder you picked.
            </span>
          )}
        {sharedWith.length > 0 && (
          <span className="field-hint" data-testid="shared-folder-note">
            {sharedFolderNote(sharedWith, branchRow.show)}
          </span>
        )}
        {branchRow.show && (
          <label
            className="switch-row own-branch"
            {...tip(branchRow.disabledReason ?? branchRow.details, { side: 'left' })}
          >
            <span>
              <strong>Own branch (recommended)</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={ownBranch.on}
              disabled={branchRow.disabledReason !== null || busy}
              onChange={(e) => ownBranch.setOn(e.target.checked)}
            />
          </label>
        )}
        {branchRow.show && ownBranch.on && error && (
          <span className="field-hint" data-tone="error">
            Switch off Own branch to work in the folder itself.
          </span>
        )}
      </div>

      <label className="field">
        <span className="field-label">Voice</span>
        <Select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voice">
          <option value="">Default</option>
          {voices.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </Select>
      </label>

      {(error ?? folder.error) && <ErrorNote error={(error ?? folder.error)!} />}
    </Modal>
  );
}
