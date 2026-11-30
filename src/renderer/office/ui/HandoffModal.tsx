import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { MAX_HANDOFF_NOTE, MAX_HANDOFF_TITLE, defaultHandoffTitle } from '@shared/handoff';
import { Icon } from '../../shared/theme/Icon';
import { useAgents } from '../../shared/useAgents';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { closeHandoff, useHandoffDraft, type HandoffDraft } from './handoffDraft';
import { Modal } from './Modal';
import { Presence } from './Presence';
import { Select } from './Select';

export function HandoffModal() {
  const draft = useHandoffDraft();
  return (
    <Presence show={draft !== null} panel>
      {draft && <HandoffConfirm key={`${draft.fromId}>${draft.toId}`} draft={draft} />}
    </Presence>
  );
}

const PREVIEW_CHARS = 1200;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function AgentChip({ agent }: { agent: AgentState }) {
  return (
    <span className="agent-chip" style={{ '--accent': agent.config.color } as CSSProperties}>
      <span className="dot" style={{ background: agent.config.color }} />
      <strong>{agent.config.name}</strong>
      <span className="muted small">{agent.config.role}</span>
    </span>
  );
}

function HandoffConfirm({ draft }: { draft: HandoffDraft }) {
  const agents = useAgents();
  const receiver = agents.find((a) => a.config.id === draft.toId) ?? null;
  const [pickedFrom, setPickedFrom] = useState<string | null>(draft.fromId);
  const others = agents.filter((a) => a.config.id !== draft.toId);
  // Without a sender yet, the only other agent is the obvious one
  const fromId = pickedFrom ?? (others.length === 1 ? (others[0]?.config.id ?? null) : null);
  const sender = fromId ? (agents.find((a) => a.config.id === fromId) ?? null) : null;

  const defaultTitle = useMemo(
    () => defaultHandoffTitle(draft.content, draft.file?.name),
    [draft.content, draft.file?.name],
  );
  const [title, setTitle] = useState(defaultTitle);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!receiver) return null;
  const name = receiver.config.name;
  const canConfirm = !busy && sender !== null && (draft.content.trim() !== '' || !!draft.file);

  const confirm = async () => {
    if (!sender || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.startHandoff({
        fromAgentId: sender.config.id,
        toAgentId: receiver.config.id,
        content: draft.content,
        title: title.trim() || defaultTitle,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(draft.file ? { filePath: draft.file.path } : {}),
      });
      if (result.ok) closeHandoff();
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const preview =
    draft.content.length > PREVIEW_CHARS
      ? `${draft.content.slice(0, PREVIEW_CHARS)}…`
      : draft.content;

  return (
    <Modal
      title="Hand off"
      subtitle={`Pass this to ${name}. Nothing is sent until you confirm.`}
      onClose={closeHandoff}
      busy={busy}
      wide
      className="handoff-modal"
      footer={
        <>
          <button
            type="button"
            className="secondary"
            onClick={() => closeHandoff()}
            disabled={busy}
          >
            Never mind
          </button>
          <button type="button" onClick={() => void confirm()} disabled={!canConfirm}>
            {busy ? 'Handing off…' : 'Hand it over'}
          </button>
        </>
      }
    >
      <div className="handoff-route">
        {sender ? (
          <AgentChip agent={sender} />
        ) : (
          <span className="muted">Pick who hands it over</span>
        )}
        <Icon icon={ArrowRight} size="md" className="handoff-arrow" />
        <AgentChip agent={receiver} />
      </div>

      {(draft.fromId === null || draft.file) && others.length > 1 && (
        <label className="field handoff-from">
          <span className="field-label">From</span>
          <Select
            value={fromId ?? ''}
            onChange={(e) => setPickedFrom(e.target.value || null)}
            aria-label="From"
          >
            <option value="">Choose an agent…</option>
            {others.map((a) => (
              <option key={a.config.id} value={a.config.id}>
                {a.config.name} ({a.config.role})
              </option>
            ))}
          </Select>
        </label>
      )}
      {others.length === 0 && <ErrorNote error="Hire a second agent first. A handoff needs two." />}

      <label className="field">
        <span className="field-label">Folder label</span>
        <input
          type="text"
          value={title}
          maxLength={MAX_HANDOFF_TITLE}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Folder label"
        />
      </label>

      <div className="handoff-preview selectable" aria-label="Content to hand off">
        {draft.file ? (
          <div className="handoff-file">
            <strong>File:</strong> {draft.file.name}{' '}
            <span className="muted">({formatBytes(draft.file.size)})</span>
            <div className="muted small">
              It is copied into {name}&apos;s workspace (in a &quot;handoffs&quot; folder) and the
              turn says where it is. Nothing is overwritten.
            </div>
          </div>
        ) : (
          <pre>{preview}</pre>
        )}
      </div>

      <label className="field">
        <span className="field-label">Add a note (optional)</span>
        <textarea
          value={note}
          maxLength={MAX_HANDOFF_NOTE}
          rows={2}
          onChange={(e) => setNote(e.target.value)}
          placeholder={`Anything you want ${name} to know`}
        />
      </label>

      <p className="handoff-cost" data-testid="handoff-cost">
        This will start <strong>1 turn</strong> for <strong>{name}</strong>.
        {receiver.busy && (
          <span className="muted">
            {' '}
            {name} is busy, so the folder waits in its tray and starts when it finishes.
          </span>
        )}
      </p>
      {error && <ErrorNote error={error} agent={name} />}
    </Modal>
  );
}
