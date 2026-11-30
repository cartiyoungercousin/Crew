import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowUpRight, CornerDownLeft, MessageSquarePlus, X } from 'lucide-react';
import {
  SCRATCH_ROW_ID,
  cycleIndex,
  parseQuickInput,
  pushRecent,
  quickAgents,
  rankRows,
  resolveSubmit,
  rowId,
  searchChanged,
  type QuickAgent,
  type QuickReply,
  type QuickRow,
} from '@shared/quickChat';
import type { QuickChatModeMessage } from '@shared/quickStart';
import { friendlyError } from '../shared/copy';
import { Icon } from '../shared/theme/Icon';
import { useAgents } from '../shared/useAgents';
import { useRooms } from '../shared/roomStores';
import { barDraft } from './barDraft';

const RECENT_KEY = 'crew.quickchat.recent';

function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : [];
  } catch {
    return [];
  }
}

function saveRecent(recent: readonly string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // a window without storage just forgets the order
  }
}

function useMode(): QuickChatModeMessage {
  const [message, setMessage] = useState<QuickChatModeMessage>({
    mode: 'hidden',
    openedAt: 0,
    seq: 0,
  });
  useEffect(
    () =>
      window.crew.quickStart.chat.onMode((next) =>
        setMessage((cur) => (next.seq > cur.seq ? next : cur)),
      ),
    [],
  );
  return message;
}

export function QuickChat() {
  const message = useMode();
  if (message.mode === 'reply' && message.reply) {
    return <ReplyPanel key={message.seq} reply={message.reply} />;
  }
  return <Bar key={message.seq} active={message.mode === 'bar'} openedAt={message.openedAt} />;
}

function Bar({ active, openedAt }: { active: boolean; openedAt: number }) {
  const agents = useAgents();
  const rooms = useRooms();
  const quick = useMemo(() => quickAgents(agents, rooms), [agents, rooms]);
  const [text, setText] = useState(() => barDraft.read().text);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [pickedId, setPickedId] = useState<string | null>(null);
  // a send that failed after the bar had closed: told now, at the next opening
  const [error, setError] = useState<string | null>(() => {
    if (!active) return null;
    const late = barDraft.read().error;
    barDraft.clearError();
    return late;
  });
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const query = parseQuickInput(text).query;
  const rows = useMemo(() => rankRows(quick, query, recent), [quick, query, recent]);
  const found = pickedId === null ? -1 : rows.findIndex((r) => rowId(r) === pickedId);
  const index = found === -1 ? 0 : found;
  const target = rows[index] ?? null;

  // Shown: take the keyboard, then report when the first frame with the bar in it was painted (the
  // open latency).
  useEffect(() => {
    if (!active) return;
    const box = inputRef.current;
    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() =>
        window.crew.quickStart.chat.shown(openedAt, performance.timeOrigin + performance.now()),
      );
    });
    const refocus = () => inputRef.current?.focus();
    window.addEventListener('focus', refocus);
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      window.removeEventListener('focus', refocus);
    };
  }, [active, openedAt]);

  // The box is off while a message is on its way
  useEffect(() => {
    if (active && !busy) inputRef.current?.focus();
  }, [active, busy]);

  // The window is as tall as its list (whole rows, up to six).
  useEffect(() => {
    if (active) window.crew.quickStart.chat.resize(rows.length);
  }, [active, rows.length]);

  // Keep the highlighted row in view when Tab walks down a long list.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [index, rows.length]);

  const move = useCallback(
    (backwards: boolean) => {
      const next = rows[cycleIndex(rows.length, index, backwards)];
      if (next) setPickedId(rowId(next));
    },
    [rows, index],
  );

  const close = () => window.crew.quickStart.chat.close();
  // Each opening of the bar is a new Bar (keyed by main's mode seq)
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const type = (value: string) => {
    barDraft.typed(value);
    setText(value);
  };

  const send = async (row: QuickRow, message: string) => {
    const sentText = text;
    setBusy(true);
    setError(null);
    barDraft.sending(sentText);
    let watching: string | null = null;
    // The message did not go.
    const fail = (reason: string, agentId: string | null) => {
      const here = mounted.current;
      barDraft.failed(sentText, here ? null : reason);
      if (here) setError(reason);
      if (agentId) window.crew.quickStart.chat.cancel(agentId, here ? undefined : reason);
    };
    try {
      let agentId: string;
      if (row.kind === 'scratch') {
        const scratch = await window.crew.quickStart.ensureScratch(true);
        if (!scratch.ok) {
          fail(scratch.error, null);
          return;
        }
        agentId = scratch.agentId;
      } else {
        agentId = row.agent.id;
      }
      // Watch the agent's next turn first (so even an instant failure finds the user)
      window.crew.quickStart.chat.expect(agentId);
      watching = agentId;
      const result = await window.crew.sendMessage(agentId, message);
      if (!result.ok) {
        watching = null;
        fail(result.error, agentId);
        return;
      }
      watching = null;
      const next = pushRecent(recent, agentId);
      saveRecent(next);
      if (!mounted.current) return;
      setRecent(next);
      close();
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e), watching);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (busy) return;
    const action = resolveSubmit(text, rows, index);
    if (action.kind === 'none') return;
    if (action.kind === 'pick') {
      setPickedId(rowId(action.row));
      type('');
      return;
    }
    void send(action.row, action.message);
  };

  // The keys belong to the window, not to the text box
  const onKeyDown = (e: globalThis.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      move(e.shiftKey);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowUp');
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  // (re-subscribed after each render so it always sees the latest list and text; a few listeners a
  // second at most)
  useEffect(() => {
    if (!active) return;
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const name = target
    ? target.kind === 'scratch'
      ? 'a new scratch chat'
      : target.agent.name
    : 'nobody';
  const placeholder =
    target?.kind === 'scratch' ? 'Ask anything. No project folder.' : `Message ${name}…`;

  return (
    <div className="qc" data-active={active} role="dialog" aria-label="Quick chat">
      <div className="qc-input">
        <TargetChip row={target} anyAgents={quick.length > 0} />
        <textarea
          ref={inputRef}
          className="qc-text"
          rows={1}
          value={text}
          disabled={busy}
          placeholder={placeholder}
          aria-label="Message"
          spellCheck
          onChange={(e) => {
            // a new search starts at its best match again; a message typed after a pick or a search
            // word keeps the agent
            if (searchChanged(text, e.target.value)) setPickedId(null);
            type(e.target.value);
            setError(null);
          }}
        />
      </div>

      {rows.length > 0 && (
        <ul className="qc-list" role="listbox" aria-label="Who to message" ref={listRef}>
          {rows.map((row, i) => (
            <Row
              key={rowId(row)}
              row={row}
              selected={i === index}
              onPick={() => {
                setPickedId(rowId(row));
                inputRef.current?.focus();
              }}
            />
          ))}
        </ul>
      )}

      <div className="qc-foot">
        {error ? (
          <span className="qc-error" role="alert">
            {
              friendlyError(error, target?.kind === 'agent' ? { agent: target.agent.name } : {})
                .message
            }
          </span>
        ) : (
          <>
            <span className="qc-hint">
              <kbd>
                <Icon icon={CornerDownLeft} size={12} />
              </kbd>
              Send
            </span>
            <span className="qc-hint">
              <kbd>Tab</kbd>
              Next agent
            </span>
            <span className="qc-hint">
              <kbd>@</kbd>
              Find
            </span>
          </>
        )}
        <span className="qc-spacer" />
        <span className="qc-hint">
          <kbd>Esc</kbd>
          Close
        </span>
      </div>
    </div>
  );
}

function TargetChip({ row, anyAgents }: { row: QuickRow | null; anyAgents: boolean }) {
  if (!row)
    return (
      <span className="qc-chip qc-chip-empty">{anyAgents ? 'No match' : 'No agents yet'}</span>
    );
  if (row.kind === 'scratch')
    return (
      <span className="qc-chip" data-kind="scratch">
        <span className="qc-face qc-face-scratch" aria-hidden="true">
          <Icon icon={MessageSquarePlus} size={14} />
        </span>
        <span className="qc-chip-name">Scratch</span>
      </span>
    );
  return (
    <span className="qc-chip">
      <Face agent={row.agent} />
      <span className="qc-chip-name">{row.agent.name}</span>
    </span>
  );
}

function Face({ agent }: { agent: QuickAgent }) {
  return (
    <span
      className="qc-face"
      style={{ '--accent': agent.color } as CSSProperties}
      aria-hidden="true"
    >
      {agent.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

function Row({ row, selected, onPick }: { row: QuickRow; selected: boolean; onPick: () => void }) {
  if (row.kind === 'scratch') {
    return (
      <li
        className="qc-row"
        role="option"
        aria-selected={selected}
        data-selected={selected}
        data-row={SCRATCH_ROW_ID}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPick}
      >
        <span className="qc-face qc-face-scratch" aria-hidden="true">
          <Icon icon={MessageSquarePlus} size={14} />
        </span>
        <span className="qc-row-main">
          <span className="qc-row-name">New scratch chat</span>
          <span className="qc-row-sub">Just ask. No project folder.</span>
        </span>
      </li>
    );
  }
  const { agent } = row;
  // the same words the desk overlay and the strip use ("Needs you", "Working")
  const status = agent.needsYou ? 'Needs you' : agent.busy ? 'Working' : '';
  return (
    <li
      className="qc-row"
      role="option"
      aria-selected={selected}
      data-selected={selected}
      data-row={agent.id}
      style={{ '--accent': agent.color } as CSSProperties}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
    >
      <Face agent={agent} />
      <span className="qc-row-main">
        <span className="qc-row-name">{agent.name}</span>
        <span className="qc-row-sub">{agent.role}</span>
      </span>
      {agent.roomName && <span className="qc-row-room">{agent.roomName}</span>}
      {status && (
        <span className="qc-row-state" data-state={agent.needsYou ? 'wait' : 'work'}>
          {status}
        </span>
      )}
    </li>
  );
}

// How long a reply panel stays before it goes by itself; the pointer on it holds it.
const REPLY_MS = 14_000;

const KIND_LABEL: Record<QuickReply['kind'], string> = {
  reply: 'replied',
  needs_you: 'needs you',
  error: 'hit a snag',
};

function ReplyPanel({ reply }: { reply: QuickReply }) {
  const [held, setHeld] = useState(false);
  const close = () => window.crew.quickStart.chat.close();

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(close, REPLY_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  const open = () => {
    void window.crew.focusAgentInOffice(reply.agentId).catch(() => undefined);
    close();
  };

  return (
    <div
      className="qc qc-reply"
      data-kind={reply.kind}
      role="status"
      aria-label={`${reply.agentName} ${KIND_LABEL[reply.kind]}`}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onKeyDown={(e) => e.key === 'Escape' && close()}
    >
      <div className="qc-reply-head">
        <span className="qc-reply-title">
          <strong>{reply.agentName}</strong> {KIND_LABEL[reply.kind]}
        </span>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Dismiss"
          onClick={close}
        >
          <Icon icon={X} />
        </button>
      </div>
      <p className="qc-reply-text">{reply.text}</p>
      <div className="qc-reply-actions">
        <button type="button" className="compact" onClick={open}>
          <Icon icon={ArrowUpRight} />
          Open chat
        </button>
      </div>
    </div>
  );
}
