import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { MAX_NAME_LENGTH } from '@shared/agent';
import {
  MAX_CREW,
  MAX_ROOM_NAME,
  PROJECT_TEMPLATES,
  newProjectMissing,
  folderName,
  projectSlug,
  type CreateProjectResult,
  type NewProjectEngine,
  type ProjectPathInfo,
  type ProjectTemplateId,
} from '@shared/rooms';
import { permissionWords, type AgentTemplate } from '@shared/agentTemplates';
import { notesFromText } from '@shared/claudeMd';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useAppState } from '../../../shared/useAppState';
import { useAllTemplates } from '../../../shared/roomStores';
import {
  ENGINES,
  ENGINE_INFO,
  engineReadyIn,
  isEngine,
  lastUsedEngine,
  pickDefaultEngine,
} from '@shared/engines';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { PathText } from '../PathText';
import { Presence } from '../Presence';
import { Select } from '../Select';
import { Tip } from '../Tip';
import { closeNewProject, useNewProjectOpen, type NewProjectOpen } from './newProjectState';
import {
  appendNoteLines,
  assignColors,
  claudeMdBlockFor,
  crewMembers,
  crewRowsFor,
  projectInputFrom,
  roleNotesText,
  selectedInOrder,
  type CrewRow,
} from './newProjectForm';
import { chooseCharacters } from './crewCharacters';
import { ConnectWork } from '../connect/ConnectWork';
import { useFolderDrop } from '../connect/useFolderDrop';
import { useMaybeOffice } from '../useOffice';
import { HooksPreviewDialog } from './HooksPreviewDialog';
import { transitionToRoom } from './roomSwitch';

interface HostProps {
  /** called after Create worked: the window plays the new room's welcome */
  onCreated: (result: Extract<CreateProjectResult, { ok: true }>) => void;
}

export function NewProjectHost({ onCreated }: HostProps) {
  const open = useNewProjectOpen();
  return (
    <Presence show={open !== null} panel>
      {open !== null && (
        <NewProjectModal
          initialExisting={open.existingFolder ?? null}
          initial={open}
          onClose={closeNewProject}
          onCreated={onCreated}
        />
      )}
    </Presence>
  );
}

// Ask main what is at the place the form points to, 300 ms after the inputs settle; a stale answer
// is ignored.
export function useProjectPath(
  name: string,
  startFrom: 'new' | 'existing',
  parentFolder: string | null,
  existingFolder: string | null,
): ProjectPathInfo | null {
  const [info, setInfo] = useState<{ key: string; value: ProjectPathInfo } | null>(null);
  const key = `${startFrom}|${startFrom === 'new' ? name.trim() + '|' + (parentFolder ?? '') : (existingFolder ?? '')}`;
  useEffect(() => {
    const picked = startFrom === 'new' ? parentFolder : existingFolder;
    if (picked === null) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      window.crew
        .inspectProjectPath({
          name,
          startFrom,
          ...(startFrom === 'new' ? { parentFolder: picked } : { existingFolder: picked }),
        })
        .then((value) => {
          if (!stale) setInfo({ key, value });
        })
        .catch(() => {
          if (!stale) setInfo(null);
        });
    }, 300);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
    // `key` already stands for name, startFrom and the folder
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return info !== null && info.key === key ? info.value : null;
}

// The rows the user has, plus an unticked row for every template that arrived after them.
function withAllTemplates(
  rows: readonly CrewRow[],
  templates: readonly AgentTemplate[],
): CrewRow[] {
  const known = new Set(rows.map((r) => r.templateId));
  const extra = templates
    .filter((t) => !known.has(t.id))
    .map((t) => ({ templateId: t.id, selected: false, name: t.name }));
  return extra.length > 0 ? [...rows, ...extra] : [...rows];
}

function templatesWithNotes(rows: readonly CrewRow[], templates: readonly AgentTemplate[]) {
  return rows.some((r) => r.selected && templates.find((t) => t.id === r.templateId)?.instructions);
}

export function NewProjectModal({
  initialExisting,
  initial,
  onClose,
  onCreated,
}: {
  initialExisting: string | null;
  // What the one-box start had already worked out (its "Customize…").
  initial?: NewProjectOpen;
  onClose: () => void;
  onCreated: HostProps['onCreated'];
}) {
  const agents = useAgents();
  const templates = useAllTemplates();
  const appState = useAppState();

  const [name, setName] = useState(initial?.name ?? '');
  const [startFrom, setStartFrom] = useState<'new' | 'existing'>(
    initialExisting ? 'existing' : 'new',
  );
  const [parentFolder, setParentFolder] = useState<string | null>(initial?.parentFolder ?? null);
  const [existingFolder, setExistingFolder] = useState<string | null>(initialExisting);
  const [gitInit, setGitInit] = useState(true);
  const [template, setTemplate] = useState<ProjectTemplateId>(initial?.template ?? 'blank');
  const [engineChoice, setEngineChoice] = useState<NewProjectEngine | null>(null);
  const [isolate, setIsolate] = useState(true);
  const [chosenRows, setRows] = useState<CrewRow[]>(() =>
    crewRowsFor(templates, initial?.template ?? 'blank'),
  );
  // The user's own templates may load after the dialog opens: they appear as unticked rows
  const rows = withAllTemplates(chosenRows, templates);
  const [notesText, setNotesText] = useState('');
  const [writeClaudeMd, setWriteClaudeMd] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touchedName, setTouchedName] = useState(Boolean(initial?.name));
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const office = useMaybeOffice();
  const [hooksOpen, setHooksOpen] = useState(false);

  useEffect(() => nameRef.current?.focus(), []);

  // Claude Code when it works on this computer, the practice agents when it does not (the user can
  // switch).
  const engine: NewProjectEngine =
    engineChoice ?? pickDefaultEngine((e) => engineReadyIn(appState, e), lastUsedEngine(agents));
  const real = isEngine(engine);

  const info = useProjectPath(name, startFrom, parentFolder, existingFolder);
  const folderShown = startFrom === 'new' ? parentFolder : existingFolder;
  const crewCount = rows.filter((r) => r.selected).length;
  const slug = projectSlug(name);
  const notes = notesFromText(notesText);
  const block = claudeMdBlockFor(notesText);

  const missing = newProjectMissing({
    name,
    startFrom,
    parentFolder,
    existingFolder,
    crewCount,
    pathInfo: info,
    engine,
  });
  const freeSeats = Math.max(0, 8 - agents.filter((a) => a.config.adapter !== 'external').length);
  const noRoom = crewCount > freeSeats ? `The office has room for ${freeSeats} more.` : null;
  const blocked = missing ?? noRoom;

  const pickTemplate = (id: ProjectTemplateId) => {
    setTemplate(id);
    setRows((prev) => crewRowsFor(templates, id, withAllTemplates(prev, templates)));
  };

  const pick = async (purpose: 'parent' | 'project') => {
    setError(null);
    try {
      const picked = await window.crew.pickFolder(purpose);
      if (!picked) return;
      if (purpose === 'parent') setParentFolder(picked);
      else {
        setExistingFolder(picked);
        if (name.trim() === '') setName(picked.split(/[\\/]/).filter(Boolean).pop() ?? '');
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const deleteTemplate = async (id: string) => {
    setConfirmDelete(null);
    try {
      const result = await window.crew.deleteAgentTemplate(id);
      if (!result.ok) setError(result.error);
      else setRows((prev) => prev.filter((r) => r.templateId !== id));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const setRow = (id: string, patch: Partial<CrewRow>) =>
    setRows((prev) =>
      withAllTemplates(prev, templates).map((r) => (r.templateId === id ? { ...r, ...patch } : r)),
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (blocked !== null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const chosen = selectedInOrder(rows, template);
      const taken = agents.map((a) => a.config.color);
      const colors = assignColors(chosen.length, taken);
      const characterIds = chooseCharacters(
        chosen.map((r) => templates.find((t) => t.id === r.templateId)?.character ?? 'any'),
      );
      const crew = crewMembers(chosen, templates, colors, characterIds);
      const result = await window.crew.createProject(
        projectInputFrom(
          {
            name,
            startFrom,
            parentFolder,
            existingFolder,
            gitInit,
            template,
            engine,
            isolate,
            notesText,
            writeClaudeMd,
          },
          crew,
        ),
      );
      if (result.ok) {
        onClose();
        onCreated(result);
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // A folder dropped on the window is the same as choosing it under "An existing folder"
  useFolderDrop(!busy, (dropped) => {
    setError(null);
    setStartFrom('existing');
    setExistingFolder(dropped);
    if (name.trim() === '') setName(folderName(dropped));
  });

  const isRepo = info?.isGit ?? false;
  const showIsolate = real && isRepo && (info?.hasCommits ?? false);

  return (
    <>
      <Modal
        title="New project"
        subtitle="Nothing runs until you message your crew."
        onClose={onClose}
        busy={busy}
        wide
        onSubmit={(e) => void submit(e)}
        className="new-project"
        footer={
          <>
            <button type="button" className="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <Tip text={blocked ?? ''} side="top">
              <button type="submit" disabled={blocked !== null || busy}>
                {busy ? 'Creating…' : 'Create project'}
              </button>
            </Tip>
          </>
        }
      >
        <div className="cw-modal-block">
          <ConnectWork
            hideWhenEmpty
            onSetupHooks={() => setHooksOpen(true)}
            onConnected={({ roomIds }) => {
              onClose();
              const first = roomIds[0];
              if (first) void transitionToRoom(office, first);
            }}
            disabled={busy}
          />
        </div>

        <label className="field">
          <span className="field-label">Name</span>
          <input
            ref={nameRef}
            type="text"
            value={name}
            maxLength={MAX_ROOM_NAME}
            placeholder="Recipe box"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouchedName(true)}
            aria-invalid={touchedName && name.trim() === ''}
          />
          {touchedName && name.trim() === '' && (
            <span className="field-hint" data-tone="error">
              Give the project a name.
            </span>
          )}
        </label>

        <fieldset className="field form-perms">
          <legend className="field-label">Start from</legend>
          <label className="option">
            <input
              type="radio"
              name="np-start"
              checked={startFrom === 'new'}
              onChange={() => setStartFrom('new')}
            />
            <span className="option-name">A new folder</span>
            <span className="option-note">Crew makes it for you.</span>
          </label>
          <label className="option">
            <input
              type="radio"
              name="np-start"
              checked={startFrom === 'existing'}
              onChange={() => setStartFrom('existing')}
            />
            <span className="option-name">An existing folder</span>
            <span className="option-note">Your files stay as they are.</span>
          </label>
        </fieldset>

        <div className="field">
          <span className="field-label">{startFrom === 'new' ? 'Location' : 'Folder'}</span>
          <div className="workspace-line">
            {folderShown ? (
              <PathText path={folderShown} mode="short" />
            ) : (
              <span className="faint path-text">
                {startFrom === 'new' ? 'Choose where it goes' : 'Choose the folder'}
              </span>
            )}
            <button
              type="button"
              className="secondary compact"
              onClick={() => void pick(startFrom === 'new' ? 'parent' : 'project')}
            >
              Choose…
            </button>
          </div>
          {startFrom === 'new' && folderShown && name.trim() !== '' && (
            <p className="np-result small muted">
              Creates{' '}
              <PathText
                path={info?.folder ? info.folder : `${folderShown}/${slug}`}
                mode="middle"
                max={64}
              />
            </p>
          )}
          {info?.problem && (
            <span className="field-hint" data-tone="error">
              {info.problem}
            </span>
          )}
          {info && info.disallowed && real && (
            <span className="field-hint" data-tone="error">
              Claude Code can’t work in a temp or app folder. Choose a project folder, or run on the
              practice agents.
            </span>
          )}
          {startFrom === 'new' && info?.exists && info.hasFiles && (
            <span className="field-hint" data-tone="error">
              That folder already has files. Use “An existing folder” instead.
            </span>
          )}
          {startFrom === 'existing' && info?.roomId && (
            <span className="field-hint">This folder already has a room; the crew joins it.</span>
          )}
        </div>

        <div className="field">
          <span className="field-label">Starter</span>
          <div className="np-templates" role="radiogroup" aria-label="Starter template">
            {PROJECT_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={template === t.id}
                className="np-template"
                onClick={() => pickTemplate(t.id)}
              >
                <span className="np-template-name">{t.label}</span>
                <span className="np-template-note">{t.blurb}</span>
              </button>
            ))}
          </div>
          <p className="field-hint">
            Adds a README and, with git, a .gitignore. No code is written for you.
          </p>
        </div>

        <div className="field">
          <span className="field-label">
            Crew{' '}
            <span className="np-count">
              {crewCount} of {MAX_CREW}
            </span>
          </span>
          <ul className="np-crew" aria-label="Starter crew">
            {rows.map((row) => {
              const t = templates.find((x) => x.id === row.templateId);
              if (!t) return null;
              return (
                <li key={row.templateId} className="np-crew-row" data-on={row.selected}>
                  <label className="np-crew-pick">
                    <input
                      type="checkbox"
                      checked={row.selected}
                      onChange={(e) => setRow(row.templateId, { selected: e.target.checked })}
                      aria-label={`${t.role}`}
                    />
                    <span className="np-crew-role">{t.role}</span>
                  </label>
                  <input
                    type="text"
                    className="np-crew-name"
                    value={row.name}
                    maxLength={MAX_NAME_LENGTH}
                    disabled={!row.selected}
                    onChange={(e) => setRow(row.templateId, { name: e.target.value })}
                    aria-label={`${t.role}’s name`}
                  />
                  <span className="np-crew-end">
                    <span
                      className="np-crew-meta small muted"
                      {...(t.instructions ? tip(t.instructions, { side: 'left' }) : {})}
                    >
                      {permissionWords(t.permissionProfile)}
                      {t.builtin ? '' : ' · yours'}
                    </span>
                    {!t.builtin &&
                      (confirmDelete === t.id ? (
                        <button
                          type="button"
                          className="danger compact"
                          onClick={() => void deleteTemplate(t.id)}
                        >
                          Delete template
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ghost icon-button compact"
                          aria-label={`Delete the ${t.name} template`}
                          onClick={() => setConfirmDelete(t.id)}
                          {...tip('Delete this template')}
                        >
                          <Icon icon={Trash2} />
                        </button>
                      ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="form-grid">
          <div className="field">
            <span className="field-label">Runs on</span>
            <Select
              value={engine}
              onChange={(e) => setEngineChoice(e.target.value as NewProjectEngine)}
              aria-label="Engine"
            >
              {ENGINES.map((e) => (
                <option key={e} value={e} disabled={!engineReadyIn(appState, e)}>
                  {ENGINE_INFO[e].label}
                  {engineReadyIn(appState, e) ? '' : ' (set up first)'}
                </option>
              ))}
              <option value="mock">Practice (no AI)</option>
            </Select>
          </div>
          <label className="switch-row np-git">
            <span>
              <strong>Set up git</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={isRepo ? true : gitInit}
              disabled={isRepo}
              onChange={(e) => setGitInit(e.target.checked)}
              {...tip(
                isRepo
                  ? 'This folder is already a git repository.'
                  : 'Runs git init and adds a .gitignore for the starter.',
                { side: 'left' },
              )}
            />
          </label>
        </div>

        {showIsolate && (
          <label className="switch-row own-branch">
            <span>
              <strong>Each agent on its own branch</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={isolate}
              onChange={(e) => setIsolate(e.target.checked)}
              {...tip('Every agent works in a private copy, so they never overwrite each other.', {
                side: 'left',
              })}
            />
          </label>
        )}

        <div className="field">
          <span className="field-label">
            Project notes <span className="np-count">optional</span>
          </span>
          <textarea
            className="np-notes"
            rows={3}
            value={notesText}
            placeholder="One note per line: Use TypeScript. Ask before adding a dependency."
            onChange={(e) => setNotesText(e.target.value)}
            aria-label="Project notes"
          />
          {templatesWithNotes(rows, templates) && (
            <button
              type="button"
              className="ghost compact np-add-roles"
              onClick={() =>
                setNotesText((t) =>
                  appendNoteLines(t, roleNotesText(selectedInOrder(rows, template), templates)),
                )
              }
            >
              Add the crew’s role notes
            </button>
          )}
        </div>

        {notes.length > 0 && (
          <div className="field np-claude">
            <label className="switch-row">
              <span>
                <strong>Write these to CLAUDE.md</strong>
              </span>
              <input
                type="checkbox"
                className="switch"
                role="switch"
                checked={writeClaudeMd}
                onChange={(e) => setWriteClaudeMd(e.target.checked)}
                {...tip(
                  info?.hasClaudeMd
                    ? 'This folder already has a CLAUDE.md. The block is added at its end; your text is untouched.'
                    : 'Creates CLAUDE.md in the project folder. Agents read it at the start of every turn.',
                  { side: 'left' },
                )}
              />
            </label>
            {writeClaudeMd ? (
              <>
                <pre className="np-block" aria-label="Exactly what Create writes to CLAUDE.md">
                  {block}
                </pre>
                <p className="field-hint">
                  {info?.hasClaudeMd
                    ? 'Create adds exactly this to the end of the existing CLAUDE.md.'
                    : 'Create writes exactly this to a new CLAUDE.md.'}
                </p>
              </>
            ) : (
              <p className="field-hint">The notes stay on the room’s corkboard only.</p>
            )}
          </div>
        )}

        {noRoom && !missing && (
          <span className="field-hint" data-tone="error">
            {noRoom}
          </span>
        )}
        {error && <ErrorNote error={error} />}
      </Modal>
      {/* beside the dialog, not inside it */}
      <Presence show={hooksOpen}>
        {hooksOpen && <HooksPreviewDialog onClose={() => setHooksOpen(false)} />}
      </Presence>
    </>
  );
}
