import { useEffect, useMemo, useState } from 'react';
import { FileWarning } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useCollisions } from '../../../shared/utilityStores';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Tip } from '../Tip';
import { HireNotice } from './HireNotice';
import {
  CHOICE_NOTE_MS,
  DISMISS_ALL_TIP,
  DISMISS_TIP,
  HAND_ALL_TIP,
  HAND_TIP,
  PAUSE_TIP,
  collisionGroupTitle,
  confirmPause,
  giveLabel,
  groupCollisions,
  latestChoiceNote,
  shortPath,
  type CollisionGroup,
} from './collisionText';

const FILES_SHOWN = 3;

interface Who {
  id: string;
  name: string;
  color: string;
  busy: boolean;
}

export function CollisionCards() {
  const { collisions, choices } = useCollisions();
  const agents = useAgents();
  // One card per pair of agents: a pair editing three files is one problem, with a count
  const ordered = useMemo(() => groupCollisions(collisions), [collisions]);
  const people = useMemo(
    () =>
      new Map<string, Who>(
        agents.map((a) => [
          a.config.id,
          { id: a.config.id, name: a.config.name, color: a.config.color, busy: a.busy },
        ]),
      ),
    [agents],
  );

  // The newest "X owns the file" choice, shown for a minute and then removed (one timer, only while
  // shown)
  const [now, setNow] = useState(() => Date.now());
  const note = latestChoiceNote(choices, (id) => people.get(id)?.name, now);
  const noteKey = note?.key ?? null;
  const noteTs = note?.ts ?? null;
  useEffect(() => {
    if (noteKey === null || noteTs === null) return;
    // The clock is only re-read when the note is due to go (the timer's callback), never while
    // rendering
    const left = Math.max(0, noteTs + CHOICE_NOTE_MS - Date.now());
    const timer = window.setTimeout(() => setNow(Date.now()), left + 250);
    return () => window.clearTimeout(timer);
  }, [noteKey, noteTs]);

  return (
    <>
      {(ordered.length > 0 || note) && (
        <div className="collision-stack" role="region" aria-label="Files two agents are editing">
          {ordered.map((group) => (
            <CollisionCard key={group.id} group={group} people={people} />
          ))}
          {note && (
            <p className="collision-note muted small" aria-live="polite">
              {note.text}
            </p>
          )}
        </div>
      )}
      {/* The line after hiring an agent (it has nothing to do with collisions; it just shares this host) */}
      <HireNotice />
    </>
  );
}

function CollisionCard({
  group,
  people,
}: {
  group: CollisionGroup;
  people: ReadonlyMap<string, Who>;
}) {
  const [first, second] = group.agents;
  const count = group.collisions.length;
  const files = group.collisions.map((c) => c.file);
  const title = collisionGroupTitle(group, (id) => people.get(id)?.name);
  const a = people.get(first);
  const b = people.get(second);
  const [stopping, setStopping] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Run the same user action for every file of the pair (one at a time; the first failure is
  // shown).
  const run = async (action: (collisionId: string) => Promise<{ ok: boolean; error?: string }>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      for (const c of group.collisions) {
        const result = await action(c.id);
        if (!result.ok) {
          setError(result.error ?? 'That did not work.');
          break;
        }
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setStopping(null);
    }
  };

  const stopTarget = stopping === null ? null : people.get(stopping);

  return (
    <article className="collision-card" aria-label={title} data-count={count}>
      <header className="collision-head">
        <Icon icon={FileWarning} size="md" />
        <strong>{title}</strong>
        {count > 1 && (
          <span className="collision-count" aria-label={`${count} files`}>
            {count}
          </span>
        )}
      </header>
      {files.slice(0, FILES_SHOWN).map((file) => (
        <code key={file} className="collision-path" {...tip(file)}>
          {shortPath(file)}
        </code>
      ))}
      {files.length > FILES_SHOWN && (
        <span className="faint small">and {files.length - FILES_SHOWN} more</span>
      )}
      <ul className="collision-people">
        {([a, b] as const).map((who, i) => (
          <li key={i === 0 ? first : second}>
            <span className="dot" style={{ background: who?.color ?? 'var(--accent-fallback)' }} />
            <span>{who?.name ?? 'A removed agent'}</span>
            {count === 1 && (
              <span className="faint small">{i === 0 ? 'wrote first' : 'wrote second'}</span>
            )}
          </li>
        ))}
      </ul>

      {stopTarget ? (
        <div
          className="confirm-box"
          role="alertdialog"
          aria-label="Stop agent"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setStopping(null);
          }}
        >
          <strong>{confirmPause(stopTarget.name)}</strong>
          <div className="confirm-actions">
            <button
              type="button"
              className="danger compact"
              disabled={busy}
              onClick={() =>
                void run((id) => window.crew.pauseAgentForCollision(id, stopTarget.id))
              }
            >
              Stop turn
            </button>
            <button
              type="button"
              className="secondary compact"
              autoFocus
              disabled={busy}
              onClick={() => setStopping(null)}
            >
              Keep going
            </button>
          </div>
        </div>
      ) : (
        <div className="collision-actions">
          {([a, b] as const).map((who, i) => {
            const id = i === 0 ? first : second;
            const name = who?.name ?? 'agent';
            return (
              <Tip
                key={`pause-${id}`}
                text={who && !who.busy ? `${name} is not working right now.` : PAUSE_TIP}
              >
                <button
                  type="button"
                  className="ghost compact"
                  disabled={busy || !who || !who.busy}
                  onClick={() => setStopping(id)}
                >
                  Pause {name}
                </button>
              </Tip>
            );
          })}
          {([a, b] as const).map((who, i) => {
            const id = i === 0 ? first : second;
            const name = who?.name ?? 'agent';
            return (
              <Tip key={`give-${id}`} text={count > 1 ? HAND_ALL_TIP : HAND_TIP}>
                <button
                  type="button"
                  className="ghost compact"
                  disabled={busy || !who}
                  onClick={() => void run((cid) => window.crew.handFileTo(cid, id))}
                >
                  {giveLabel(count, name)}
                </button>
              </Tip>
            );
          })}
          <Tip text={count > 1 ? DISMISS_ALL_TIP : DISMISS_TIP}>
            <button
              type="button"
              className="secondary compact"
              disabled={busy}
              onClick={() => void run((cid) => window.crew.dismissCollision(cid))}
            >
              {count > 1 ? 'Dismiss all' : 'Dismiss'}
            </button>
          </Tip>
        </div>
      )}
      {error && <ErrorNote error={error} />}
    </article>
  );
}
