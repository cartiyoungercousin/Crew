import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { buildExport } from '@shared/historyExport/build';
import { EXPORT_FORMATS, suggestedName, type ExportFormat } from '@shared/historyExport/ipc';
import { copyTextOf, flowPicture, renderExport } from '@shared/historyExport/render';
import { svgDataUrl } from '@shared/historyExport/svg';
import type { ExportContext, ExportModel, ScopeKind } from '@shared/historyExport/types';
import type { ExportReadRequest, ExportReadResult } from '@shared/historyExport/ipc';
import { localDayStart } from '@shared/tokenStats';
import { useRooms } from '../../../shared/roomStores';
import { useAgents } from '../../../shared/useAgents';
import { Icon } from '../../../shared/theme/Icon';
import { Modal } from '../Modal';
import { ExpandControl } from '../panelChrome/ExpandControl';
import { usePanelSize } from '../panelChrome/useExpandable';
import { Select } from '../Select';
import { copyExportText, readTurns, saveExport } from './exportActions';
import { svgToPng } from './exportPng';
import {
  EXPORT_RANGES,
  loadPrefs,
  savePrefs,
  type ExportPrefs,
  type ExportRange,
  type ExportTarget,
} from './exportState';

interface Props {
  target: ExportTarget;
  onClose: () => void;
  openCount: number;
}

type Say = { tone: 'ok' | 'warn'; text: string } | null;

let marked = false;

function Choice<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string;
  label: string;
  value: T;
  options: readonly { id: T; label: string; hint?: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.id} title={o.hint}>
          <input
            type="radio"
            name={name}
            checked={value === o.id}
            onChange={() => onChange(o.id)}
            aria-label={o.label}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

const SCOPES: readonly { id: ScopeKind; label: string }[] = [
  { id: 'turn', label: 'This turn' },
  { id: 'agent', label: 'This agent' },
  { id: 'project', label: 'This project' },
];

const rangeStart = (range: ExportRange, now: number): number => {
  const days = EXPORT_RANGES.find((r) => r.id === range)?.days ?? 7;
  return localDayStart(now, days - 1);
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function HistoryExportModal({ target, onClose, openCount }: Props) {
  const [prefs, setPrefs] = useState<ExportPrefs>(loadPrefs);
  const rooms = useRooms();
  const agents = useAgents();
  const [openedAt] = useState(() => Date.now());
  const [scope, setScope] = useState<ScopeKind>(target.scope);
  const [agentId, setAgentId] = useState<string>(() =>
    target.scope === 'project' ? '' : target.agentId,
  );
  const [roomId, setRoomId] = useState<string | null>(() => {
    if (target.scope === 'project') {
      if (rooms.some((r) => r.id === target.roomId)) return target.roomId;
      return rooms.length === 1 ? (rooms[0]?.id ?? null) : null;
    }
    return null;
  });
  const [read, setRead] = useState<{ key: string; result: ExportReadResult | null } | null>(null);
  const [busy, setBusy] = useState<'save' | 'copy' | null>(null);
  const [say, setSay] = useState<Say>(null);
  // the shared expand control
  const { size, setSize } = usePanelSize('history-export', { modal: true });

  // an agent chosen before any exists: the first agent of the project, else the first agent
  const agentChoices = useMemo(
    () => agents.map((a) => ({ id: a.config.id, name: a.config.name })),
    [agents],
  );
  const effectiveAgent = agentId !== '' ? agentId : (agentChoices[0]?.id ?? '');
  const projectOfAgent = agents.find((a) => a.config.id === effectiveAgent)?.config.roomId ?? null;

  const request = useMemo<ExportReadRequest | null>(() => {
    const from = rangeStart(prefs.range, openedAt);
    if (scope === 'turn' && target.scope === 'turn')
      return { scope: 'turn', agentId: target.agentId, turnId: target.turnId };
    if (scope === 'agent')
      return effectiveAgent ? { scope: 'agent', agentId: effectiveAgent, from } : null;
    return { scope: 'project', roomId, from };
  }, [scope, target, effectiveAgent, roomId, prefs.range, openedAt]);

  // read the turns after the window has painted: opening never waits for them.
  const key = `${JSON.stringify(request)}:${openCount}`;
  useEffect(() => {
    if (!request) return;
    let live = true;
    readTurns(request)
      .then((result) => {
        if (live) setRead({ key, result });
      })
      .catch(() => {
        if (live) setRead({ key, result: null });
      });
    return () => {
      live = false;
    };
  }, [request, key]);
  const data = read?.result ?? null;
  const loading = read?.key !== key;
  const failed = read?.key === key && read.result === null;

  const update = useCallback((patch: Partial<ExportPrefs>) => {
    setSay(null);
    setPrefs((old) => {
      const next = { ...old, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const roomName = roomId ? (rooms.find((r) => r.id === roomId)?.name ?? null) : null;

  const built = useMemo(() => {
    if (!data) return null;
    const first = data.turns[0];
    const effectiveName =
      scope === 'turn'
        ? (first?.title ?? 'One turn')
        : scope === 'agent'
          ? (agentChoices.find((a) => a.id === effectiveAgent)?.name ?? first?.agentName ?? 'Agent')
          : (roomName ?? 'All projects');
    const roots: Record<string, string> = {};
    for (const r of rooms) roots[r.id] = r.folder;
    const colors: Record<string, string> = {};
    for (const a of agents) colors[a.config.id] = a.config.color;
    const ctx: ExportContext = {
      scope,
      name: effectiveName,
      rangeLabel:
        scope === 'turn'
          ? 'One turn'
          : (EXPORT_RANGES.find((r) => r.id === prefs.range)?.label ?? ''),
      roots,
      colors,
      now: openedAt,
      omitted: Math.max(0, data.total - data.turns.length),
    };
    const model = buildExport(data.turns, ctx, { includeReplies: prefs.includeReplies });
    return { model };
  }, [
    data,
    scope,
    agentChoices,
    effectiveAgent,
    roomName,
    rooms,
    agents,
    prefs.range,
    prefs.includeReplies,
    openedAt,
  ]);
  const model: ExportModel | null = built?.model ?? null;
  const hasTurns = (model?.turns.length ?? 0) > 0;

  // what the preview shows: the picture (PNG and HTML) or the start of the text
  const preview = useMemo(() => {
    if (!model || !hasTurns) return null;
    if (prefs.format === 'png' || prefs.format === 'html') {
      const { svg, layout } = flowPicture(model);
      return {
        kind: 'image' as const,
        url: svgDataUrl(svg),
        width: layout.width,
        height: layout.height,
        hidden: layout.hiddenTurns,
        shown: layout.shownTurns,
      };
    }
    const r = renderExport(model, prefs.format);
    const text = r.kind === 'text' ? r.text : '';
    const lines = text.split('\n');
    const head = lines.slice(0, 70).join('\n');
    return {
      kind: 'text' as const,
      text: head.length > 9000 ? `${head.slice(0, 9000)}…` : head,
      more: lines.length > 70 || head.length > 9000,
    };
  }, [model, hasTurns, prefs.format]);

  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!preview || !stageRef.current) return;
    if (!marked) {
      marked = true;
      performance.mark('crew:history-export-previewed');
    }
  }, [preview]);

  const act = async (kind: 'save' | 'copy') => {
    if (!model || !hasTurns || busy) return;
    setBusy(kind);
    setSay(null);
    const began = performance.now();
    try {
      if (kind === 'copy') {
        const result = await copyExportText(copyTextOf(model, prefs.format));
        setSay(
          result.ok
            ? {
                tone: 'ok',
                text:
                  prefs.format === 'mmd'
                    ? 'Copied the Mermaid flowchart.'
                    : 'Copied the Markdown report.',
              }
            : { tone: 'warn', text: 'The text could not be copied. Save it instead.' },
        );
      } else {
        const name = suggestedName(model.name, model.scope, openedAt);
        const rendered = renderExport(model, prefs.format);
        const data =
          rendered.kind === 'png'
            ? await svgToPng(rendered.svg, rendered.width, rendered.height)
            : rendered.text;
        const result = await saveExport(prefs.format, name, data);
        if (result.ok)
          setSay({
            tone: 'ok',
            text: `Saved as ${result.path.split(/[\\/]/).pop() ?? 'the file'}.`,
          });
        else if (result.code !== 'cancelled')
          setSay({ tone: 'warn', text: 'The file could not be saved. Try another folder.' });
      }
    } catch {
      setSay({ tone: 'warn', text: 'The file could not be made. Try again.' });
    } finally {
      stageRef.current?.setAttribute(
        'data-export-ms',
        String(Math.round(performance.now() - began)),
      );
      setBusy(null);
    }
  };

  const t = model?.totals;
  const note = !model
    ? ''
    : !hasTurns
      ? ''
      : preview?.kind === 'image' && preview.hidden > 0 && prefs.format === 'png'
        ? `The picture shows the first ${preview.shown} of ${model.turns.length} turns. Markdown and HTML have all of them.`
        : model.omitted > 0
          ? `Crew reads the newest 100 turns at once; ${plural(model.omitted, 'older turn is', 'older turns are')} left out.`
          : t
            ? `${plural(t.turns, 'turn', 'turns')} · ${plural(model.lanes.length, 'agent', 'agents')} · ${plural(t.files, 'file', 'files')} changed${
                model.handoffs.length > 0
                  ? ` · ${plural(model.handoffs.length, 'shared file link', 'shared file links')}`
                  : ''
              }`
            : '';

  const widerRange: ExportRange | null =
    scope !== 'turn' && prefs.range !== 'month'
      ? prefs.range === 'today'
        ? 'week'
        : 'month'
      : null;

  const copyLabel = prefs.format === 'mmd' ? 'Copy Mermaid' : 'Copy Markdown';
  const scopes = target.scope === 'turn' ? SCOPES : SCOPES.filter((s) => s.id !== 'turn');

  return (
    <Modal
      title="Export history"
      subtitle="A flowchart or a readable report from what Crew recorded. Nothing is uploaded."
      onClose={onClose}
      wide
      className={`hx-modal${size === 'large' ? ' hx-large' : ''}`}
      footer={
        <>
          <button type="button" className="secondary hx-cancel" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="secondary"
            disabled={!hasTurns || busy !== null}
            onClick={() => void act('copy')}
            data-testid="hx-copy"
          >
            <Icon icon={Copy} />
            {copyLabel}
          </button>
          <button
            type="button"
            disabled={!hasTurns || busy !== null}
            onClick={() => void act('save')}
            data-testid="hx-save"
          >
            <Icon icon={Download} />
            Save…
          </button>
        </>
      }
    >
      <div className="hx-controls">
        <Choice
          name="hx-scope"
          label="What to export"
          value={scope}
          options={scopes}
          onChange={(id) => {
            setSay(null);
            setScope(id);
            if (id === 'project' && roomId === null && target.scope !== 'project' && projectOfAgent)
              setRoomId(projectOfAgent);
            if (id === 'agent' && agentId === '') setAgentId(effectiveAgent);
          }}
        />
        {scope === 'project' ? (
          <Select
            aria-label="Project"
            value={roomId ?? ''}
            onChange={(e) => {
              setSay(null);
              setRoomId(e.target.value === '' ? null : e.target.value);
            }}
          >
            <option value="">All projects</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        ) : scope === 'agent' ? (
          <Select
            aria-label="Agent"
            value={effectiveAgent}
            onChange={(e) => {
              setSay(null);
              setAgentId(e.target.value);
            }}
          >
            {agentChoices.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        ) : (
          <Select aria-label="Turn" value="turn" disabled onChange={() => undefined}>
            <option value="turn">{data?.turns[0]?.agentName ?? 'This turn'}</option>
          </Select>
        )}
        <Select
          aria-label="Date range"
          value={scope === 'turn' ? 'turn' : prefs.range}
          disabled={scope === 'turn'}
          onChange={(e) => update({ range: e.target.value as ExportRange })}
        >
          {scope === 'turn' && <option value="turn">This turn only</option>}
          {EXPORT_RANGES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="hx-format">
        <Choice
          name="hx-format"
          label="Format"
          value={prefs.format}
          options={EXPORT_FORMATS.map((f) => ({ id: f.id, label: f.label, hint: f.hint }))}
          onChange={(format: ExportFormat) => update({ format })}
        />
        <label className="hx-check">
          <input
            type="checkbox"
            checked={prefs.includeReplies}
            onChange={(e) => update({ includeReplies: e.target.checked })}
            data-testid="hx-replies"
          />
          <span>Include reply previews</span>
        </label>
      </div>
      <p className="hx-hint muted small">
        {EXPORT_FORMATS.find((f) => f.id === prefs.format)?.hint}.{' '}
        {prefs.includeReplies
          ? 'Adds the first line of each turn’s last reply.'
          : 'Replies are left out. No file contents are ever included.'}
      </p>

      <div className="hx-frame">
        <ExpandControl
          size={size}
          onChange={setSize}
          subject="export preview"
          className="hx-expand"
        />
        <div
          className="hx-stage"
          ref={stageRef}
          data-format={prefs.format}
          data-busy={loading ? 'true' : undefined}
          aria-busy={loading}
          data-testid="hx-stage"
        >
          {preview?.kind === 'image' ? (
            <img
              className="hx-image"
              key={preview.url.length + prefs.format}
              src={preview.url}
              width={preview.width}
              height={preview.height}
              alt={`Flowchart of ${model?.turns.length ?? 0} turns`}
              data-testid="hx-image"
            />
          ) : preview?.kind === 'text' ? (
            <pre
              className="hx-text"
              tabIndex={0}
              aria-label="Start of the export"
              data-testid="hx-text"
            >
              {preview.text}
              {preview.more ? '\n…' : ''}
            </pre>
          ) : (
            <div className="hx-empty" data-testid="hx-empty">
              {loading || !data ? (
                <p className="muted">
                  {failed ? 'Crew could not read your history just now.' : 'Reading your history…'}
                </p>
              ) : failed ? (
                <p className="muted">Crew could not read your history just now.</p>
              ) : (
                <>
                  <p className="hx-empty-title">
                    Nothing recorded for this {scope === 'turn' ? 'turn' : 'range'}.
                  </p>
                  <p className="muted">Crew keeps 30 days of turns on this computer.</p>
                  {widerRange && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => update({ range: widerRange })}
                    >
                      Try {EXPORT_RANGES.find((r) => r.id === widerRange)?.label.toLowerCase()}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <p className="hx-note" role="status" data-tone={say?.tone} data-testid="hx-status">
        {say?.text ?? note}
      </p>
    </Modal>
  );
}
