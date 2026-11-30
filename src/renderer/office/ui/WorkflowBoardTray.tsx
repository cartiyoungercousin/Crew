import type { PointerEvent as ReactPointerEvent } from 'react';
import type { AgentState } from '@shared/agent';
import type { StepKind } from '@shared/workflow';
import { STEP_KIND_INFO, kindUnavailable } from '@shared/workflowEditorModel';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { AgentSticker } from './AgentSticker';
import { KIND_ICON } from './workflowKinds';

interface Props {
  agents: readonly AgentState[];
  /** the board is read only (a run is on it, or a replay) */
  disabled: boolean;
  full: boolean;
  onKindPointerDown: (kind: StepKind, event: ReactPointerEvent<HTMLElement>) => void;
  onKindClick: (kind: StepKind) => void;
  onStickerPointerDown: (agentId: string, event: ReactPointerEvent<HTMLElement>) => void;
}

export function WorkflowBoardTray({
  agents,
  disabled,
  full,
  onKindPointerDown,
  onKindClick,
  onStickerPointerDown,
}: Props) {
  return (
    <div className="wfb-tray" data-disabled={disabled || undefined} aria-label="Card tray">
      <div className="wfb-tray-slots" role="group" aria-label="Step types">
        {STEP_KIND_INFO.map((info) => {
          const off = kindUnavailable(info.kind);
          const blocked = disabled || full || off !== null;
          return (
            <button
              key={info.kind}
              type="button"
              className="wfb-slot-button"
              data-kind={info.kind}
              disabled={blocked}
              onPointerDown={(e) => {
                if (!blocked && e.button === 0) onKindPointerDown(info.kind, e);
              }}
              onClick={() => onKindClick(info.kind)}
              {...tip(
                off ??
                  (full ? 'The board is full: 24 steps.' : `${info.hint} Drag it onto the board.`),
              )}
            >
              <span className="wfb-slot-card">
                <Icon icon={KIND_ICON[info.kind]} size="md" />
              </span>
              <span className="wfb-slot-label">{info.label}</span>
            </button>
          );
        })}
      </div>
      <div className="wfb-tray-faces" role="group" aria-label="Agents. Drag a face onto a card.">
        {agents.length === 0 && (
          <span className="muted small">Hire an agent to get a face to pin.</span>
        )}
        {agents.map((a) => (
          <AgentSticker
            key={a.config.id}
            agentId={a.config.id}
            size={40}
            label
            className="wfb-tray-sticker"
            title={`${a.config.name}: drag onto a card to assign`}
            onPointerDown={(e) => {
              if (!disabled && e.button === 0) onStickerPointerDown(a.config.id, e);
            }}
          />
        ))}
      </div>
    </div>
  );
}
