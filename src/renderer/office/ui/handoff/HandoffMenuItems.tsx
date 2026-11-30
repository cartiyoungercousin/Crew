import type { AgentState } from '@shared/agent';
import {
  COPY_RESUME_COMMAND,
  HANDOFF_DESKTOP_ENABLED,
  OPEN_IN_CLAUDE_APP,
  handoffAvailability,
} from '@shared/sessionHandoff';
import { tip } from '../../../shared/theme/TooltipHost';
import { ErrorNote } from '../ErrorNote';
import { useHandoffRun } from './useHandoffRun';
import '../handoff.css';

/** Which of the two items the menu shows for an agent */
export function handoffMenuItems(
  agent: Pick<AgentState, 'config' | 'busy' | 'turnCount' | 'away' | 'messages'>,
  desktopEnabled = HANDOFF_DESKTOP_ENABLED,
): { id: 'open-app' | 'copy-resume'; label: string; blockedBy: string | null }[] {
  const available = handoffAvailability(agent);
  if (available.state === 'none') return [];
  const blockedBy = available.state === 'blocked' ? available.reason : null;
  return [
    ...(desktopEnabled ? [{ id: 'open-app' as const, label: OPEN_IN_CLAUDE_APP, blockedBy }] : []),
    { id: 'copy-resume' as const, label: COPY_RESUME_COMMAND, blockedBy },
  ];
}

export function HandoffMenuItems({ agent }: { agent: AgentState }) {
  const handoff = useHandoffRun();
  const items = handoffMenuItems(agent);
  if (items.length === 0) return null;
  const id = agent.config.id;
  return (
    <>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className="ghost"
          data-testid={item.id === 'open-app' ? 'menu-open-claude-app' : 'menu-copy-resume'}
          disabled={handoff.busy}
          {...(item.blockedBy
            ? { 'aria-disabled': true as const, 'data-blocked': 'true', ...tip(item.blockedBy) }
            : {})}
          onClick={() => {
            if (item.blockedBy) handoff.say(item.blockedBy);
            else if (item.id === 'open-app')
              void handoff.run(() => window.crew.handoffClaudeApp(id));
            else void handoff.run(() => window.crew.handoffTerminal(id), true);
          }}
        >
          {item.label}
        </button>
      ))}
      {handoff.note && (
        <p className="handoff-menu-note" role="status">
          {handoff.note}
        </p>
      )}
      {handoff.problem && <ErrorNote error={handoff.problem.error} agent={agent.config.name} />}
    </>
  );
}
