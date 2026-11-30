import { useEffect, useRef, useState, type FormEvent } from 'react';
import { agentStore } from '../../../shared/agentStore';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Presence } from '../Presence';
import { clearProjectIntro, useProjectIntro } from './projectIntro';

export function BuildingCard({ onSent }: { onSent: (agentId: string) => void }) {
  const intro = useProjectIntro();
  const open = intro.phase === 'ask' && intro.leadId !== null;
  return (
    <Presence show={open} exit="--dur-slow" panel>
      {open && intro.leadId && (
        <CardBody
          leadId={intro.leadId}
          roomName={intro.roomName}
          initialText={intro.initialText ?? ''}
          onSent={onSent}
        />
      )}
    </Presence>
  );
}

function CardBody({
  leadId,
  roomName,
  initialText,
  onSent,
}: {
  leadId: string;
  roomName: string;
  initialText: string;
  onSent: (agentId: string) => void;
}) {
  const lead = agentStore.getAgent(leadId);
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);

  const name = lead?.config.name ?? 'your lead';
  const ready = text.trim() !== '' && lead !== undefined && !lead.busy;

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.sendMessage(leadId, text.trim());
      if (result.ok) {
        clearProjectIntro();
        onSent(leadId);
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
    <div
      className="building-wrap"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) {
          e.stopPropagation();
          clearProjectIntro();
        }
      }}
    >
      <form
        className="building-card"
        onSubmit={(e) => void send(e)}
        aria-label="What are we building?"
      >
        <h2>What are we building?</h2>
        <p className="muted small">
          This goes to {name}, the lead of {roomName}. It starts one turn when you send it.
        </p>
        <textarea
          ref={ref}
          rows={4}
          value={text}
          placeholder="A small app that keeps my recipes and builds a shopping list."
          aria-label={`Message to ${name}`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {error && <ErrorNote error={error} agent={name} />}
        <div className="building-actions">
          <button type="button" className="ghost" onClick={clearProjectIntro} disabled={busy}>
            Not yet
          </button>
          <button type="submit" disabled={!ready || busy}>
            {busy ? 'Sending…' : `Send to ${name}`}
          </button>
        </div>
      </form>
    </div>
  );
}
