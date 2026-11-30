import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from 'react';
import { ArrowLeftRight, CircleAlert, FileUp, RotateCw, Trash2 } from 'lucide-react';
import { CUSTOM_LIMITS } from '@shared/customCharacter/limits';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { settingsStore } from '../../shared/settingsStore';
import { CustomPreview, type PreviewView } from '../character/custom/CustomPreview';
import {
  IMPORT_STEP_LABELS,
  importCharacterFile,
  type ImportProgress,
  type ImportStep,
} from '../character/custom/importFlow';
import { characterRegistry, type RosterCharacter } from '../character/registry';
import { errorMessage } from './format';
import { Modal } from './Modal';
import { redrawPortrait, useCharacterPortrait } from './AgentSticker';
import { useOffice } from './useOffice';
import {
  HEIGHT_RANGE,
  factorOf,
  fileLabel,
  foundLine,
  kindOfDef,
  percent,
  scaleFor,
  summaryLine,
} from './customCharacterText';
import type { ImportReport } from '@shared/customCharacter/types';
import './customCharacter.css';

export type UseTarget =
  { kind: 'agent'; agentId: string; name: string } | { kind: 'avatar' } | null;

interface Props {
  // Start on this file (a drop or a picked path) instead of the "choose" stage.
  path?: string;
  characterId?: string;
  target?: UseTarget;
  onClose: () => void;
}

type Phase = 'choose' | 'working' | 'edit';

const STEP_ORDER: ImportStep[] = ['reading', 'shrinking', 'preparing'];

function useRosterEntry(id: string | null): RosterCharacter | null {
  useEffect(() => {
    void characterRegistry.load();
  }, []);
  return useSyncExternalStore(characterRegistry.subscribe.bind(characterRegistry), () =>
    id ? characterRegistry.get(id) : null,
  );
}

export function CustomCharacterModal({ path, characterId, target = null, onClose }: Props) {
  const [phase, setPhase] = useState<Phase>(characterId ? 'edit' : path ? 'working' : 'choose');
  const [id, setId] = useState<string | null>(characterId ?? null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgress>({ step: 'reading' });
  const [fileName, setFileName] = useState(path ? fileLabel(path) : '');
  const started = useRef(false);

  const start = useCallback(async (file: string) => {
    setError(null);
    setFileName(fileLabel(file));
    setProgress({ step: 'reading' });
    setPhase('working');
    const outcome = await importCharacterFile(file, setProgress);
    if (!outcome.ok) {
      setError(outcome.error);
      setPhase('choose');
      return;
    }
    setId(outcome.id);
    setReport(outcome.report);
    setPhase('edit');
  }, []);

  useEffect(() => {
    if (path && !started.current) {
      started.current = true;
      void start(path);
    }
  }, [path, start]);

  const choose = async (): Promise<void> => {
    setError(null);
    try {
      const picked = await window.crew.pickCharacterFile();
      if (picked) await start(picked.path);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const title = phase === 'edit' ? 'Your character' : 'Add a character';
  const subtitle =
    phase === 'choose'
      ? 'A VRM, a .glb person or an animal. It is copied into Crew; the original file is not touched.'
      : phase === 'working'
        ? fileName
        : 'Check it faces the right way and fits the desk. Changes are saved as you make them.';

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      busy={phase === 'working'}
      className="custom-modal"
      footer={
        phase === 'edit' && id ? (
          <EditFooter id={id} target={target} onClose={onClose} />
        ) : (
          <button
            type="button"
            className="secondary"
            onClick={onClose}
            disabled={phase === 'working'}
          >
            Cancel
          </button>
        )
      }
    >
      {phase === 'choose' && (
        <ChoosePanel
          error={error}
          onChoose={() => void choose()}
          onDropFile={(p) => void start(p)}
        />
      )}
      {phase === 'working' && <WorkingPanel progress={progress} />}
      {phase === 'edit' && id && <EditPanel id={id} report={report} />}
    </Modal>
  );
}

function ChoosePanel({
  error,
  onChoose,
  onDropFile,
}: {
  error: string | null;
  onChoose: () => void;
  onDropFile: (path: string) => void;
}) {
  const [over, setOver] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (!file) return;
    const path = window.crew.getPathForFile(file);
    if (path) onDropFile(path);
    else setDropError('Crew could not read where that file is. Use Choose a file instead.');
  };
  const shown = error ?? dropError;
  return (
    <div className="custom-choose">
      <div
        className="drop-zone"
        data-over={over}
        onDragEnter={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setOver(false);
        }}
        onDrop={onDrop}
      >
        <Icon icon={FileUp} size="lg" />
        <p className="drop-title">Drop a character file here</p>
        <p className="muted small">
          .vrm (VRoid Studio, VRoid Hub), .glb or .gltf: a person or a four-legged animal.
        </p>
        <button type="button" onClick={onChoose}>
          Choose a file…
        </button>
      </div>
      {shown && (
        <div className="error-note" role="alert">
          <Icon icon={CircleAlert} size="md" />
          <span className="error-note-text">{shown}</span>
        </div>
      )}
      <p className="muted small">
        Up to {Math.round(CUSTOM_LIMITS.maxFileBytes / 1048576)} MB and{' '}
        {Math.round(CUSTOM_LIMITS.maxTriangles / 1000)} k triangles. Big textures are made lighter
        for you. Your files stay on this computer.
      </p>
    </div>
  );
}

function WorkingPanel({ progress }: { progress: ImportProgress }) {
  const current = STEP_ORDER.indexOf(progress.step);
  return (
    <div className="custom-working" role="status" aria-live="polite">
      <ol className="steps">
        {STEP_ORDER.map((step, i) => (
          <li key={step} data-state={i < current ? 'done' : i === current ? 'active' : 'todo'}>
            <span className="step-dot" aria-hidden="true" />
            <span>{IMPORT_STEP_LABELS[step]}</span>
            {step === 'shrinking' && i === current && progress.fraction !== undefined && (
              <span className="muted small">{Math.round(progress.fraction * 100)}%</span>
            )}
          </li>
        ))}
      </ol>
      <div className="progress-bar" aria-hidden="true">
        <span
          style={{
            transform: `scaleX(${Math.min(1, (Math.max(0, current) + (progress.fraction ?? 0.35)) / STEP_ORDER.length)})`,
          }}
        />
      </div>
    </div>
  );
}

const VIEWS: { id: PreviewView; label: string }[] = [
  { id: 'idle', label: 'Standing' },
  { id: 'walk', label: 'Walking' },
  { id: 'desk', label: 'At the desk' },
];

function useSaver(id: string) {
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useCallback(
    (patch: Parameters<typeof window.crew.updateCustomCharacter>[1]): Promise<boolean> => {
      setState('saving');
      const job = chain.current.then(async () => {
        try {
          const result = await window.crew.updateCustomCharacter(id, patch);
          if (!result.ok) {
            setState('failed');
            setMessage(result.error);
            return false;
          }
          setState('saved');
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setState('idle'), 1600);
          return true;
        } catch (e) {
          setState('failed');
          setMessage(errorMessage(e));
          return false;
        }
      });
      chain.current = job;
      return job;
    },
    [id],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  return { save, state, message };
}

function EditPanel({ id, report }: { id: string; report: ImportReport | null }) {
  const entry = useRosterEntry(id);
  const def = entry?.def ?? null;
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<CustomPreview | null>(null);
  const [view, setView] = useState<PreviewView>('idle');
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const { save, state, message } = useSaver(id);
  const portrait = useCharacterPortrait(loaded ? id : null);

  // the rig in the preview was built at this height factor; the slider shows the difference at once
  const loadedFactor = useRef(1);
  const [factor, setFactor] = useState(() => (def ? factorOf(def) : 1));
  const [name, setName] = useState(def?.name ?? '');
  const seeded = useRef(false);
  useEffect(() => {
    if (def && !seeded.current) {
      seeded.current = true;
      setFactor(factorOf(def));
      setName(def.name);
      loadedFactor.current = factorOf(def);
    }
  }, [def]);

  const reload = useCallback(async (): Promise<void> => {
    const p = preview.current;
    if (!p) return;
    setLoadFailed(false);
    const ok = await p.show(id);
    const current = characterRegistry.get(id)?.def;
    loadedFactor.current = current ? factorOf(current) : 1;
    p.setRelativeScale(1);
    setLoaded(ok);
    setLoadFailed(!ok);
  }, [id]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const p = new CustomPreview(el, characterRegistry);
    preview.current = p;
    const observer = new ResizeObserver(() => p.resize());
    observer.observe(el);
    void reload();
    return () => {
      observer.disconnect();
      p.dispose();
      preview.current = null;
    };
  }, [reload]);

  const rig = def ? kindOfDef(def) : 'humanoid';
  // The two fixes keep their own state here (the saved definition arrives a moment later)
  const [turn, setTurn] = useState(0);
  const [swapped, setSwapped] = useState(false);
  const fixesSeeded = useRef(false);
  useEffect(() => {
    if (def && !fixesSeeded.current) {
      fixesSeeded.current = true;
      setTurn(def.custom?.turn ?? 0);
      setSwapped(def.custom?.swapSides ?? false);
    }
  }, [def]);
  const rebuilding = useRef(0);

  const rebuild = async (patch: { turn?: number; swapSides?: boolean }): Promise<void> => {
    const before = { turn, swapped };
    if (patch.turn !== undefined) {
      setTurn(patch.turn);
      preview.current?.turnNow();
    }
    if (patch.swapSides !== undefined) setSwapped(patch.swapSides);
    rebuilding.current++;
    const saved = await save(patch);
    rebuilding.current--;
    if (!saved) {
      setTurn(before.turn);
      setSwapped(before.swapped);
    }
    if (rebuilding.current > 0) return; // another press is on its way: load once, after it
    await characterRegistry.refresh();
    redrawPortrait(id);
    await reload();
  };

  // height: seen at once, saved a moment after the slider rests
  const heightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onHeight = (next: number): void => {
    setFactor(next);
    preview.current?.setRelativeScale(next / loadedFactor.current);
    clearTimeout(heightTimer.current);
    heightTimer.current = setTimeout(() => {
      if (def) void save({ scale: scaleFor(def, next) });
    }, 350);
  };
  useEffect(() => () => clearTimeout(heightTimer.current), []);

  const commitName = (): void => {
    const next = name.trim();
    if (next === '' || !def) {
      setName(def?.name ?? '');
      return;
    }
    if (next !== def.name) void save({ name: next });
  };

  const changeView = (next: PreviewView): void => {
    setView(next);
    preview.current?.setView(next);
  };

  if (!def) {
    return (
      <div className="custom-edit" aria-busy="true">
        <span className="skeleton custom-skeleton" />
      </div>
    );
  }
  return (
    <div className="custom-edit">
      <div className="custom-stage">
        <div className="custom-viewport" style={{ ['--card-accent' as string]: def.accent }}>
          <canvas
            ref={canvas}
            aria-label={`${def.name}: ${VIEWS.find((v) => v.id === view)?.label.toLowerCase()}`}
          />
          {!loaded && !loadFailed && (
            <span className="skeleton custom-skeleton" aria-hidden="true" />
          )}
          {loadFailed && (
            <p className="custom-load-failed" role="alert">
              Crew could not load this model. Remove it and try another file.
            </p>
          )}
        </div>
        <div className="segmented" role="radiogroup" aria-label="Preview">
          {VIEWS.map((v) => (
            <label key={v.id}>
              <input
                type="radio"
                name="custom-view"
                checked={view === v.id}
                onChange={() => changeView(v.id)}
              />
              <span>{v.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="custom-fields">
        <div className="custom-name-row">
          <span className="custom-face" aria-hidden="true">
            {portrait ? (
              <img src={portrait} alt="" draggable={false} />
            ) : (
              <span className="skeleton" />
            )}
          </span>
          <label className="custom-field">
            <span className="setting-label">Name</span>
            <input
              type="text"
              value={name}
              maxLength={CUSTOM_LIMITS.maxNameLength}
              onChange={(e) => setName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </label>
        </div>
        <p className="muted small custom-summary">
          {def.custom
            ? summaryLine(
                rig,
                report?.triangles ?? def.custom.stats.triangles,
                report?.fileBytes ?? def.custom.stats.fileBytes,
              )
            : null}
        </p>

        <div className="custom-field">
          <div className="setting-line">
            <label htmlFor="custom-height" className="setting-label">
              Height
            </label>
            <span className="muted small">{percent(factor)}</span>
          </div>
          <input
            id="custom-height"
            type="range"
            min={HEIGHT_RANGE.min}
            max={HEIGHT_RANGE.max}
            step={HEIGHT_RANGE.step}
            value={factor}
            onChange={(e) => onHeight(Number(e.target.value))}
          />
        </div>

        <div className="custom-fixes">
          <button
            type="button"
            className="secondary compact"
            onClick={() => void rebuild({ turn: (turn + 180) % 360 })}
            {...tip('If it stands with its back to you, turn it round.', { side: 'left' })}
          >
            <Icon icon={RotateCw} /> Turn around
          </button>
          {rig === 'humanoid' && (
            <button
              type="button"
              className="secondary compact"
              aria-pressed={swapped}
              data-on={swapped}
              onClick={() => void rebuild({ swapSides: !swapped })}
              {...tip('If its left arm is on the wrong side, swap left and right.', {
                side: 'left',
              })}
            >
              <Icon icon={ArrowLeftRight} /> Swap left and right
            </button>
          )}
        </div>

        {report && (
          <div className="custom-found">
            <p className="muted small">{foundLine(report)}</p>
            {report.warnings.map((w) => (
              <p key={w} className="muted small custom-warning">
                {w}
              </p>
            ))}
          </div>
        )}
        {state === 'failed' && (
          <div className="error-note" role="alert">
            <Icon icon={CircleAlert} size="md" />
            <span className="error-note-text">{message}</span>
          </div>
        )}
        <p
          className="muted small custom-saved"
          data-visible={state === 'saving' || state === 'saved'}
          aria-live="polite"
        >
          {state === 'saving' ? 'Saving…' : 'Saved'}
        </p>
      </div>
    </div>
  );
}

function EditFooter({
  id,
  target,
  onClose,
}: {
  id: string;
  target: UseTarget;
  onClose: () => void;
}) {
  const office = useOffice();
  const entry = useRosterEntry(id);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const use = async (): Promise<void> => {
    if (!target || !entry) return;
    setBusy(true);
    setError(null);
    try {
      if (target.kind === 'avatar') await settingsStore.set('owner.avatar', id);
      else await office.chooseCharacter(target.agentId, id);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.removeCustomCharacter(id);
      if (!result.ok) {
        setError(result.error);
        setBusy(false);
        setConfirming(false);
        return;
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const useLabel =
    target?.kind === 'avatar'
      ? 'Use as my avatar'
      : target?.kind === 'agent'
        ? `Use for ${target.name}`
        : null;
  return (
    <>
      {error && <span className="custom-footer-error small">{error}</span>}
      {confirming ? (
        <>
          <span className="small custom-confirm">
            Remove {entry?.def.name ?? 'this character'}? Anyone wearing it gets a new character.
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => setConfirming(false)}
            disabled={busy}
          >
            Keep
          </button>
          <button type="button" className="danger" onClick={() => void remove()} disabled={busy}>
            Remove
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="ghost custom-remove"
            onClick={() => setConfirming(true)}
            disabled={busy}
          >
            <Icon icon={Trash2} /> Remove
          </button>
          <button
            type="button"
            className={useLabel ? 'secondary' : undefined}
            onClick={onClose}
            disabled={busy}
          >
            Done
          </button>
          {useLabel && (
            <button type="button" onClick={() => void use()} disabled={busy}>
              {useLabel}
            </button>
          )}
        </>
      )}
    </>
  );
}
