import {
  ENGINES,
  ENGINE_INFO,
  engineReadyIn,
  lastUsedEngine,
  pickDefaultEngine,
} from '@shared/engines';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, CornerDownLeft } from 'lucide-react';
import { deriveProjectName, guessTemplate } from '@shared/oneBox';
import {
  MAX_ROOM_NAME,
  PROJECT_TEMPLATES,
  newProjectMissing,
  projectSlug,
  type CreateProjectResult,
  type NewProjectEngine,
  type ProjectTemplateId,
} from '@shared/rooms';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useAppState } from '../../../shared/useAppState';
import { useAllTemplates } from '../../../shared/roomStores';
import { settingsStore } from '../../../shared/settingsStore';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { PathText } from '../PathText';
import { Tip } from '../Tip';
import { chooseCharacters } from '../rooms/crewCharacters';
import {
  assignColors,
  crewMembers,
  crewRowsFor,
  projectInputFrom,
  selectedInOrder,
  type CrewRow,
} from '../rooms/newProjectForm';
import { useProjectPath } from '../rooms/NewProjectModal';
import { openNewProject } from '../rooms/newProjectState';

interface Props {
  // The folder it is offered in, when the panel already asked main (it does as it opens
  defaultParent?: string | null;
  // What the user typed. It becomes the first message to the lead, once, after the crew is in the
  // room.
  sentence: string;
  onBack: () => void;
  onClose: () => void;
  // Create worked: the window plays the new room's welcome and then sends `sentence` to the lead.
  onCreated: (result: Extract<CreateProjectResult, { ok: true }>, sentence: string) => void;
}

export function ProjectSheet({
  sentence,
  defaultParent = null,
  onBack,
  onClose,
  onCreated,
}: Props) {
  const agents = useAgents();
  const templates = useAllTemplates();
  const appState = useAppState();
  // The engine: the one used last if it is set up, else the first that is (Claude Code, Codex),
  // else practice
  const readyEngines = ENGINES.filter((e) => engineReadyIn(appState, e));
  const [engineChoice, setEngineChoice] = useState<NewProjectEngine | null>(null);
  const engine: NewProjectEngine =
    engineChoice ?? pickDefaultEngine((e) => readyEngines.includes(e), lastUsedEngine(agents));

  const base = useMemo(() => deriveProjectName(sentence), [sentence]);
  const guessed = useMemo(() => guessTemplate(sentence), [sentence]);
  const [name, setName] = useState(base);
  const [touchedName, setTouchedName] = useState(false);
  const [template, setTemplate] = useState<ProjectTemplateId>(guessed);
  const [parent, setParent] = useState<string | null>(defaultParent);
  const [gitInit, setGitInit] = useState(true);
  const [rows, setRows] = useState<CrewRow[]>(() => crewRowsFor(templates, guessed));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createRef = useRef<HTMLButtonElement>(null);

  // The built-in templates are data, so the rows exist at once; the user's own ones arrive later as
  // unticked rows
  const allRows = useMemo(() => {
    const known = new Set(rows.map((r) => r.templateId));
    const extra = templates
      .filter((t) => !known.has(t.id))
      .map((t) => ({ templateId: t.id, selected: false, name: t.name }));
    return extra.length > 0 ? [...rows, ...extra] : rows;
  }, [rows, templates]);

  // The folder it is offered in: the last one used, else Documents. Nothing is created to find it.
  useEffect(() => {
    let cancelled = false;
    window.crew.quickStart
      .defaultProjectParent()
      .then((folder) => !cancelled && setParent((now) => now ?? folder))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const info = useProjectPath(name, 'new', parent, null);

  // A name whose folder already has files gets a number, once, until the user edits the name
  // themselves
  useEffect(() => {
    if (parent === null || touchedName) return;
    let stale = false;
    void (async () => {
      for (let n = 1; n <= 6; n++) {
        const candidate = n === 1 ? base : `${base} ${n}`;
        try {
          const probe = await window.crew.inspectProjectPath({
            name: candidate,
            startFrom: 'new',
            parentFolder: parent,
          });
          if (stale) return;
          if (!(probe.exists && probe.hasFiles)) {
            setName(candidate);
            return;
          }
        } catch {
          return;
        }
      }
    })();
    return () => {
      stale = true;
    };
  }, [parent, base, touchedName]);

  const pickTemplate = (id: ProjectTemplateId) => {
    setTemplate(id);
    setRows((prev) => crewRowsFor(templates, id, prev));
  };

  const chosen = selectedInOrder(allRows, template);
  const freeSeats = Math.max(0, 8 - agents.filter((a) => a.config.adapter !== 'external').length);
  const missing = newProjectMissing({
    name,
    startFrom: 'new',
    parentFolder: parent,
    existingFolder: null,
    crewCount: chosen.length,
    pathInfo: info,
    engine,
  });
  const noRoom = chosen.length > freeSeats ? `The office has room for ${freeSeats} more.` : null;
  const blocked = missing ?? noRoom;

  const changeParent = async () => {
    setError(null);
    try {
      const picked = await window.crew.pickFolder('parent');
      if (picked) setParent(picked);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // The create button is where Enter lands: the second Enter of "type, Enter, Enter".
  const readyToCreate = blocked === null;
  const focusedCreate = useRef(false);
  useEffect(() => {
    if (!readyToCreate || focusedCreate.current) return;
    focusedCreate.current = true;
    const active = document.activeElement;
    const inField = active instanceof HTMLInputElement && active.closest('.ob-panel') !== null;
    if (!inField) createRef.current?.focus();
  }, [readyToCreate]);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (blocked !== null || busy) return;
    setBusy(true);
    setError(null);
    try {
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
            startFrom: 'new',
            parentFolder: parent,
            existingFolder: null,
            gitInit,
            template,
            engine,
            isolate: true,
            notesText: '',
            writeClaudeMd: false,
          },
          crew,
        ),
      );
      if (result.ok) {
        if (parent !== null) void settingsStore.set('project.lastParent', parent);
        onClose();
        onCreated(result, sentence);
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Enter creates from anywhere in the sheet except a button of its own.
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (target.closest('button') && target !== createRef.current) return;
    e.preventDefault();
    if (!e.repeat) void submit();
  };

  const folder = info?.folder ?? (parent ? `${parent}/${projectSlug(name)}` : null);
  const crewLine = chosen
    .map((r) => {
      const t = templates.find((x) => x.id === r.templateId);
      return t ? `${r.name.trim() || t.name} (${t.role})` : r.name;
    })
    .join(', ');

  return (
    <form
      className="ob-sheet"
      aria-label="New project"
      onSubmit={(e) => void submit(e)}
      onKeyDown={onKeyDown}
    >
      <p className="ob-quote" {...tip(sentence, { side: 'bottom' })}>
        {sentence}
      </p>

      <label className="ob-field">
        <span className="ob-label">Name</span>
        <input
          type="text"
          className="ob-name"
          value={name}
          maxLength={MAX_ROOM_NAME}
          aria-label="Project name"
          aria-invalid={name.trim() === ''}
          onChange={(e) => {
            setName(e.target.value);
            setTouchedName(true);
          }}
        />
      </label>

      <div className="ob-field">
        <span className="ob-label">Location</span>
        <div className="ob-where">
          <span className="ob-where-path" data-testid="ob-folder">
            {folder ? <PathText path={folder} mode="middle" max={58} /> : 'Looking…'}
          </span>
          <button type="button" className="secondary compact" onClick={() => void changeParent()}>
            Change…
          </button>
        </div>
        {info?.problem && (
          <span className="ob-hint" data-tone="error">
            {info.problem}
          </span>
        )}
        {info?.exists && info.hasFiles && (
          <span className="ob-hint" data-tone="error">
            That folder already has files. Change the name.
          </span>
        )}
      </div>

      <div className="ob-field">
        <span className="ob-label">Starter</span>
        <div className="ob-chips" role="radiogroup" aria-label="Starter">
          {PROJECT_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={template === t.id}
              className="ob-chip"
              data-guess={t.id === guessed && template !== t.id}
              onClick={() => pickTemplate(t.id)}
              {...tip(t.blurb, { side: 'bottom' })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="ob-field">
        <span className="ob-label">
          Crew <span className="ob-count">{chosen.length}</span>
        </span>
        <div className="ob-crew">
          <span className="ob-crew-line" data-testid="ob-crew">
            {crewLine || 'Nobody yet'}
          </span>
          <button
            type="button"
            className="ghost compact"
            onClick={() => {
              onClose();
              openNewProject({
                name,
                template,
                ...(parent !== null ? { parentFolder: parent } : {}),
              });
            }}
          >
            Customize…
          </button>
        </div>
      </div>

      <div className="ob-row">
        <label className="ob-switch">
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={gitInit}
            onChange={(e) => setGitInit(e.target.checked)}
            {...tip('Runs git init and adds a .gitignore for the starter.', { side: 'right' })}
          />
          <span>Set up git</span>
        </label>
        <label className="ob-engine" data-engine={engine}>
          <span>Runs on</span>
          <select
            value={engine}
            aria-label="Engine"
            data-testid="ob-engine"
            onChange={(e) => setEngineChoice(e.target.value as NewProjectEngine)}
          >
            {readyEngines.map((e) => (
              <option key={e} value={e}>
                {ENGINE_INFO[e].label}
              </option>
            ))}
            <option value="mock">
              Practice agents{readyEngines.length === 0 ? ' (no AI engine is set up yet)' : ''}
            </option>
          </select>
        </label>
      </div>

      {(noRoom && !missing) || error ? (
        <div className="ob-notes">
          {noRoom && !missing && (
            <span className="ob-hint" data-tone="error">
              {noRoom}
            </span>
          )}
          {error && <ErrorNote error={error} />}
        </div>
      ) : null}

      <div className="ob-actions">
        <button type="button" className="ghost" onClick={onBack} disabled={busy}>
          <Icon icon={ArrowLeft} />
          Back
        </button>
        <span className="ob-spacer" />
        <span className="ob-fine">
          Nothing runs until the project is made. Then {chosen[0]?.name.trim() || 'the lead'} gets
          your sentence.
        </span>
        <Tip text={blocked ?? ''} side="top">
          <button ref={createRef} type="submit" disabled={blocked !== null || busy}>
            {busy ? 'Creating…' : 'Create project'}
            {!busy && <Icon icon={CornerDownLeft} />}
          </button>
        </Tip>
      </div>
    </form>
  );
}
