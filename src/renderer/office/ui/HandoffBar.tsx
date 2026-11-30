import { useEffect, useRef, useState } from 'react';
import { Copy, Info } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { CREW_AND_CLAUDE_LINES, CREW_AND_CLAUDE_TITLE } from '@shared/quitGuard';
import {
  COPY_RESUME_COMMAND,
  OPEN_IN_CLAUDE,
  OPEN_IN_CLAUDE_TARGET,
  SESSION_AWAY,
  SESSION_NAME_TIP,
  SESSION_WAITING_FOR_CLAUDE,
  chatHome,
  chatHomeText,
  firstSendNote,
  handoffAvailability,
  type ChatHome,
  type FirstSendNote,
} from '@shared/sessionHandoff';
import { copyText } from '../../shared/copyText';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import {
  firstSendNoteSeen,
  markFirstSendNoteSeen,
  ownerSends,
  shouldShowFirstSendNote,
} from './handoff/firstSendNote';
import { useHandoffRun } from './handoff/useHandoffRun';
import './handoff.css';

const EARLIER_TIP =
  'This agent moved to another tool or folder. The conversation from before is still in that tool’s own history.';

function CopyCommandButton({
  command,
  onDone,
  testId,
}: {
  command: string;
  onDone: (note: string) => void;
  testId: string;
}) {
  const press = async () =>
    onDone(
      (await copyText(command))
        ? 'Copied. Paste it in a terminal, and close it there before you go on here.'
        : `Could not copy it. Run this in a terminal: ${command}`,
    );
  return (
    <button
      type="button"
      className="ghost compact handoff-copy"
      aria-label={COPY_RESUME_COMMAND}
      onClick={() => void press()}
      data-testid={testId}
      {...tip(COPY_RESUME_COMMAND)}
    >
      <Icon icon={Copy} />
      <span className="handoff-copy-label">{COPY_RESUME_COMMAND}</span>
    </button>
  );
}

/** The line's tooltip ends with this when the line opens the note on Crew and the Claude app */
const ABOUT_TIP = `Click for “${CREW_AND_CLAUDE_TITLE}”.`;

export function HandoffBar({ agent }: { agent: AgentState }) {
  return <HandoffBarFor key={agent.config.id} agent={agent} />;
}

function HandoffBarFor({ agent }: { agent: AgentState }) {
  const id = agent.config.id;
  const handoff = useHandoffRun();
  const [about, setAbout] = useState(false);
  const [why, setWhy] = useState<{ reason: string; turn: string | null } | null>(null);
  const firstNote = useFirstSendNote(agent);

  const home = chatHome(agent);
  if (home === null) return null;

  const claude = home.engine === 'claude-cli';
  const away = agent.away === true;
  const available = handoffAvailability(agent);
  const sessionLive = claude && (away || home.handoff);
  const aboutId = `about-claude-${id}`;

  const blocked = available.state === 'blocked' ? available.reason : null;
  const press = (act: () => void) => () => {
    if (blocked !== null) setWhy({ reason: blocked, turn: agent.currentTurnId });
    else {
      setWhy(null);
      act();
    }
  };
  const blockedProps =
    blocked !== null
      ? { 'aria-disabled': true as const, 'data-blocked': 'true', ...tip(blocked) }
      : {};

  return (
    <div className="handoff-bar" data-testid="handoff-bar" data-engine={home.engine}>
      <div className="handoff-row handoff-home" data-testid="chat-home">
        {sessionLive ? (
          // the line itself opens the note on how Crew and the Claude app share the session
          <button
            type="button"
            className="handoff-home-toggle"
            aria-expanded={about}
            aria-controls={aboutId}
            onClick={() => setAbout(!about)}
            data-testid="about-claude-toggle"
          >
            <Icon icon={Info} size="sm" />
            <HomeText home={home} more={ABOUT_TIP} />
          </button>
        ) : (
          <HomeText home={home} />
        )}
        {away ? (
          <>
            <span className="handoff-away-chip" data-testid="handoff-away" {...tip(SESSION_AWAY)}>
              With Claude
            </span>
            <button
              type="button"
              className="secondary compact"
              disabled={handoff.busy}
              onClick={() => void handoff.run(() => window.crew.handoffTakeBack(id))}
              data-testid="handoff-take-back"
            >
              Take back
            </button>
          </>
        ) : home.handoff ? (
          <>
            <button
              type="button"
              className="secondary compact handoff-open"
              disabled={handoff.busy}
              onClick={press(
                () =>
                  void handoff.run(
                    OPEN_IN_CLAUDE_TARGET === 'claude-app'
                      ? () => window.crew.handoffClaudeApp(id)
                      : () => window.crew.handoffTerminal(id),
                    OPEN_IN_CLAUDE_TARGET === 'terminal',
                  ),
              )}
              data-testid="open-in-claude"
              {...blockedProps}
            >
              {OPEN_IN_CLAUDE}
            </button>
            <button
              type="button"
              className="ghost compact handoff-copy"
              aria-label={COPY_RESUME_COMMAND}
              disabled={handoff.busy}
              onClick={press(() => void handoff.run(() => window.crew.handoffTerminal(id), true))}
              data-testid="copy-resume-command"
              {...(blocked !== null ? blockedProps : tip(COPY_RESUME_COMMAND))}
            >
              <Icon icon={Copy} />
              <span className="handoff-copy-label">{COPY_RESUME_COMMAND}</span>
            </button>
          </>
        ) : home.resume !== null ? (
          <CopyCommandButton
            command={home.resume}
            onDone={handoff.say}
            testId="copy-resume-command"
          />
        ) : null}
      </div>
      {home.earlier !== null && (
        <div className="handoff-row handoff-home" data-testid="chat-home-earlier">
          <span className="handoff-home-text" {...tip(EARLIER_TIP)}>
            {home.earlier.text}
          </span>
          <CopyCommandButton
            command={home.earlier.resume}
            onDone={handoff.say}
            testId="copy-earlier-command"
          />
        </div>
      )}
      {about && sessionLive && <AboutClaudeApp id={aboutId} />}
      {firstNote.note && <FirstSendNoteView note={firstNote.note} onDone={firstNote.dismiss} />}
      {why !== null && why.reason === blocked && why.turn === agent.currentTurnId && (
        <p className="handoff-note" role="status" data-testid="handoff-why">
          {why.reason}
        </p>
      )}
      {handoff.note && (
        <p className="handoff-note" role="status">
          {handoff.note}
        </p>
      )}
      {handoff.problem && (
        <div className="handoff-problem">
          <ErrorNote error={handoff.problem.error} agent={agent.config.name} />
          {handoff.problem.canCopy && (
            <MakeCopyButton agentId={id} onDone={(text) => handoff.clearProblem(text)} />
          )}
        </div>
      )}
    </div>
  );
}

export function HomeText({ home, more }: { home: ChatHome; more?: string }) {
  const line = chatHomeText(home, true);
  const sentence = [
    line.endsWith('.') ? line : `${line}.`,
    home.name !== null ? SESSION_NAME_TIP : null,
    home.hint,
    more,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <span className="handoff-home-text" data-testid="chat-home-text" {...tip(sentence)}>
      <span className="handoff-home-lead">{home.before}</span>
      {home.name !== null && <span className="handoff-home-name">{` “${home.name}”`}</span>}
      {home.folder !== '' && (
        <>
          <span className="handoff-home-in">{' in '}</span>
          <span className="handoff-home-folder" data-wide="true">
            <bdi dir="ltr">{home.folder}</bdi>
          </span>
          <span className="handoff-home-folder" data-wide="false">
            <bdi dir="ltr">{home.folderName}</bdi>
          </span>
        </>
      )}
      {home.after !== '' && <span className="handoff-home-after">{home.after}</span>}
      {home.hint && <span className="handoff-home-hint">{home.hint}</span>}
    </span>
  );
}

function useFirstSendNote(agent: AgentState): { note: FirstSendNote | null; dismiss: () => void } {
  const id = agent.config.id;
  const { sends, latestTs } = ownerSends(agent.messages);
  // what the chat looked like when it opened (or switched to this agent)
  const before = useRef<{ agentId: string; sends: number; openedAt: number } | null>(null);
  const [shown, setShown] = useState<{ agentId: string; note: FirstSendNote } | null>(null);
  useEffect(() => {
    const was = before.current;
    const switched = was === null || was.agentId !== id;
    before.current = { agentId: id, sends, openedAt: switched ? Date.now() : was.openedAt };
    if (switched) return;
    const note = firstSendNote(agent);
    if (note === null) return;
    const now = { agentId: id, sends, latestTs };
    if (shouldShowFirstSendNote(was, now, true, firstSendNoteSeen(note.engine))) {
      markFirstSendNoteSeen(note.engine);
      setShown({ agentId: id, note });
    }
    // the agent object changes on every event; only a new send matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, sends, latestTs]);
  return {
    note: shown !== null && shown.agentId === id ? shown.note : null,
    dismiss: () => setShown(null),
  };
}

/** "This chat is saved as a Claude Code session in <folder>. You can pick it up in Claude any time */
export function FirstSendNoteView({ note, onDone }: { note: FirstSendNote; onDone: () => void }) {
  return (
    <div className="handoff-first" role="status" data-testid="first-send-note">
      <p>
        {note.lead} {note.command ? <code>{note.action}</code> : <strong>{note.action}</strong>}
        {note.after}
      </p>
      <button type="button" className="secondary compact" onClick={onDone}>
        Got it
      </button>
    </div>
  );
}

function AboutClaudeApp({ id }: { id: string }) {
  return (
    <div className="handoff-about" id={id} role="note" data-testid="about-claude">
      <ul>
        {CREW_AND_CLAUDE_LINES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

export function HeldSendBanner({
  agentId,
  onCancel,
}: {
  agentId: string;
  onCancel: () => void | Promise<void>;
}) {
  return (
    <div className="handoff-bar" data-testid="held-send-banner">
      <div className="handoff-row handoff-wrap" role="status">
        <span className="handoff-text">{SESSION_WAITING_FOR_CLAUDE}</span>
        <MakeCopyButton agentId={agentId} label="Make a copy instead" />
        <button
          type="button"
          className="ghost compact"
          onClick={() => void onCancel()}
          data-testid="held-send-cancel"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function MakeCopyButton({
  agentId,
  onDone,
  label = 'Make a copy',
}: {
  agentId: string;
  onDone?: (text: string) => void;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const press = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.handoffMakeCopy(agentId);
      if (result.ok) onDone?.(result.note ?? 'Done.');
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="secondary compact"
        disabled={busy}
        onClick={() => void press()}
        data-testid="make-copy"
      >
        {label}
      </button>
      {error && <ErrorNote error={error} />}
    </>
  );
}
