// The first-person HUD of Crew House (C6)

import { useEffect, useSyncExternalStore } from 'react';
import { Heart, X } from 'lucide-react';
import { approvalQuestion, approvalReview, SHOWS_CHARS } from '@shared/approvalText';
import type { PendingApproval } from '@shared/agent';
import { useAgent } from '../../shared/useAgents';
import { dangerSentence } from '../../shared/copy';
import { useAnswersSettling, windowAnswerGate } from '../../shared/answerGate';
import { Icon } from '../../shared/theme/Icon';
import { WalletChip } from '../../shared/beans/WalletChip';
import { useHotkey } from '../../shared/useHotkeys';
import type { HouseController } from '../HouseController';
import { isTyping } from '../typingTarget';
import { answerApproval, backToOffice, openInOffice } from '../player/actions';
import { EMOTES } from '../player/emotes';
import type { HudCard, HudState } from '../player/hud';
import { bonusPercent } from '../build/comfortView';
import { compassPoint } from '../player/playerMath';

const POINT_FOR_SLOT = ['up', 'right', 'down', 'left'] as const;

function Prompt({ hud }: { hud: HudState }) {
  if (!hud.prompt) return null;
  return (
    <div className="fp-prompt" role="status">
      <kbd>{hud.prompt.key}</kbd>
      <span>{hud.prompt.text}</span>
    </div>
  );
}

function ComfortChip({ controller }: { controller: HouseController }) {
  const view = useSyncExternalStore(controller.subscribeHome, controller.getHome);
  if (!view) return null;
  const comfort = view.comfort.home;
  return (
    <span
      className="fp-comfort"
      role="status"
      aria-label={`Comfort ${comfort}: plus ${bonusPercent(comfort)} percent on work Beans`}
      title={`Comfort ${comfort}: +${bonusPercent(comfort)}% on work Beans`}
    >
      <Icon icon={Heart} size={14} />
      {comfort}
      <span className="fp-comfort-bonus">+{bonusPercent(comfort)}%</span>
    </span>
  );
}

function Status({ hud, controller }: { hud: HudState; controller: HouseController }) {
  return (
    <div className="fp-status" aria-label="Where you are">
      <span className="fp-floor">{hud.floor}</span>
      {hud.room && <span className="fp-room">{hud.room}</span>}
      <span className="fp-sep" aria-hidden="true" />
      <span className="fp-compass">{compassPoint(hud.heading)}</span>
      <span className="fp-sep" aria-hidden="true" />
      <WalletChip variant="house" />
      <span className="fp-sep" aria-hidden="true" />
      <ComfortChip controller={controller} />
    </div>
  );
}

function Wheel({ hud }: { hud: HudState }) {
  if (!hud.wheel.open) return null;
  return (
    <div className="fp-wheel" role="menu" aria-label="Emotes">
      {EMOTES.map((e) => (
        <div
          key={e.id}
          className="fp-wheel-slot"
          data-at={POINT_FOR_SLOT[e.slot]}
          data-active={hud.wheel.slot === e.slot}
          role="menuitem"
        >
          <kbd>{e.key}</kbd>
          <span>{e.label}</span>
        </div>
      ))}
      <div className="fp-wheel-hub">Q</div>
    </div>
  );
}

/** The controls of a car or a bike, for the first seconds of a drive */
function DriveHint({ drive }: { drive: NonNullable<HudState['drive']> }) {
  return (
    <div className="fp-hint" role="note">
      <strong>
        {drive.brought ? 'Your car is out on the street' : drive.bike ? 'Riding' : 'Driving'}
      </strong>
      <ul>
        <li>
          <kbd>W</kbd> go <kbd>S</kbd> brake, reverse
        </li>
        <li>
          <kbd>A</kbd> <kbd>D</kbd> steer <kbd>Space</kbd> handbrake
        </li>
        <li>
          <kbd>L</kbd> lights <kbd>R</kbd> {drive.bike ? 'bell' : 'horn'} <kbd>V</kbd> change view
        </li>
        <li>
          <kbd>E</kbd> {drive.bike ? 'hop off' : 'get out'}
        </li>
      </ul>
    </div>
  );
}

function Hint({ hud }: { hud: HudState }) {
  // the way back is a global shortcut (it works with the mouse captured too): shown where the user
  // looks for it
  const office = useHotkey('house');
  if (hud.drive?.help) return <DriveHint drive={hud.drive} />;
  if (hud.locked) return null;
  if (hud.hint && !hud.drive) {
    return (
      <div className="fp-hint" role="note">
        <strong>Click to look around</strong>
        <ul>
          <li>
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> walk <kbd>Shift</kbd> sprint
          </li>
          <li>
            <kbd>Space</kbd> jump <kbd>C</kbd> crouch · walk into a ladder to climb
          </li>
          <li>
            <kbd>E</kbd> use <kbd>V</kbd> third person <kbd>Tab</kbd> map
          </li>
          <li>
            <kbd>B</kbd> build <kbd>P</kbd> shop <kbd>H</kbd> your house
          </li>
          <li>
            Hold <kbd>Q</kbd> for emotes <kbd>Esc</kbd> frees the mouse
          </li>
          {office.kbd && (
            <li>
              <kbd>{office.kbd}</kbd> back to the office
            </li>
          )}
        </ul>
      </div>
    );
  }
  return (
    <div className="fp-paused">
      <span>{hud.drive ? 'Click to look around' : 'Click to keep walking'}</span>
      <button type="button" className="ghost compact" onClick={() => backToOffice()}>
        Back to the office
        {office.kbd && <kbd>{office.kbd}</kbd>}
      </button>
    </div>
  );
}

function trimTo(text: string, n: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}...` : t;
}

function ApprovalCard({ agentId, controller }: { agentId: string; controller: HouseController }) {
  const agent = useAgent(agentId);
  const first: PendingApproval | undefined = agent?.pendingApprovals[0];
  const held = useAnswersSettling();
  const close = () => controller.player?.closeCard();
  const need = first ? approvalReview(first, SHOWS_CHARS.chat) : null;
  const answer = (decision: 'allow_once' | 'deny') => {
    if (!first) return;
    if (!windowAnswerGate.answer(first.requestId)) return;
    answerApproval(agentId, first.requestId, decision);
    close();
  };
  const allow = () => {
    if (need?.review) openInOffice(agentId);
    else answer('allow_once');
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // (a Y typed into a field is a letter, never an answer; a held key is one answer, not many)
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e)) return;
      const k = e.key.toLowerCase();
      if (k === 'y') {
        e.preventDefault();
        allow();
      } else if (k === 'n') {
        e.preventDefault();
        answer('deny');
      } else if (k === 'o') {
        e.preventDefault();
        openInOffice(agentId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, first?.requestId]);
  if (!agent || !first) return null;
  const { verb, subject } = approvalQuestion(first);
  const danger = first.dangerReason ? dangerSentence(first.dangerReason) : '';
  return (
    <div
      className="fp-card"
      role="dialog"
      aria-label={`${agent.config.name} needs approval`}
      data-danger={danger !== ''}
    >
      <button
        type="button"
        className="ghost icon-button compact fp-close"
        aria-label="Close"
        onClick={close}
      >
        <Icon icon={X} />
      </button>
      <div className="fp-card-head">
        <span className="fp-dot" style={{ background: agent.config.color }} aria-hidden="true" />
        <div>
          <div className="fp-card-name">{agent.config.name}</div>
          <div className="fp-card-role">{agent.config.role}</div>
        </div>
        <span className="fp-pill" data-state="needs_approval">
          Waiting for you
        </span>
      </div>
      <div className="fp-question">
        {verb}
        {subject !== '' && (
          <>
            {' '}
            <code>{subject}</code>
          </>
        )}
        ?
      </div>
      {danger && <div className="fp-danger">{danger}</div>}
      {first.target !== '' && (
        <code className="fp-exact" title={`${first.tool} in ${first.workspace}`}>
          {trimTo(first.target, 220)}
        </code>
      )}
      {need?.review && <div className="bp-note">{need.note}</div>}
      <div className="fp-actions">
        <button
          type="button"
          className="allow"
          disabled={held && !need?.review}
          data-review={need?.review ? 'true' : undefined}
          onClick={allow}
        >
          {need?.review ? 'Review' : 'Allow'} <kbd>Y</kbd>
        </button>
        <button type="button" className="danger" disabled={held} onClick={() => answer('deny')}>
          Deny <kbd>N</kbd>
        </button>
        <button type="button" className="ghost" onClick={() => openInOffice(agentId)}>
          Open in office <kbd>O</kbd>
        </button>
      </div>
    </div>
  );
}

function ElevatorCard({
  card,
  controller,
}: {
  card: Extract<HudCard, { kind: 'elevator' }>;
  controller: HouseController;
}) {
  return (
    <div className="fp-card fp-lift" role="dialog" aria-label="Elevator">
      <button
        type="button"
        className="ghost icon-button compact fp-close"
        aria-label="Close"
        onClick={() => controller.player?.closeCard()}
      >
        <Icon icon={X} />
      </button>
      <div className="fp-card-name">Elevator</div>
      <div className="fp-floors">
        {card.floors.map((f, i) => (
          <button
            key={f.level}
            type="button"
            className="fp-floor-btn"
            data-active={i === card.selected}
            data-here={f.level === card.current}
            onClick={() => controller.player?.rideTo(f.level)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <p className="fp-note">Up and down to choose, Enter to go, or press the floor number.</p>
    </div>
  );
}

export function PlayerHud({ controller }: { controller: HouseController }) {
  const hud = useSyncExternalStore(controller.hud.subscribe, controller.hud.getState);
  if (!hud.ready) return null;
  const card = hud.card;
  return (
    <div
      className="fp"
      data-mode={hud.mode}
      data-reduced={hud.reduced}
      data-quiet={hud.quiet}
      data-driving={hud.drive !== null}
    >
      {hud.mode !== 'map' && (
        <>
          <div className="fp-cross" data-active={hud.prompt !== null} aria-hidden="true" />
          <Prompt hud={hud} />
          <Status hud={hud} controller={controller} />
          <Wheel hud={hud} />
          {!hud.quiet && <Hint hud={hud} />}
          {hud.lift && (
            <div className="fp-lift-msg" role="status">
              {hud.lift}
            </div>
          )}
        </>
      )}
      {hud.mode === 'map' && (
        <>
          <div className="fp-maptag" role="note">
            <strong>Map</strong>
            <span>
              <kbd>Tab</kbd> to go back, <kbd>PgUp</kbd> <kbd>PgDn</kbd> change floor
            </span>
          </div>
          {hud.marker && (
            <div className="fp-here" style={{ left: hud.marker.x, top: hud.marker.y }}>
              You are here
            </div>
          )}
          <div className="fp-mapback">
            <button type="button" className="ghost compact" onClick={() => backToOffice()}>
              Back to the office
            </button>
          </div>
        </>
      )}
      {card?.kind === 'approval' && <ApprovalCard agentId={card.agentId} controller={controller} />}
      {card?.kind === 'elevator' && <ElevatorCard card={card} controller={controller} />}
    </div>
  );
}
