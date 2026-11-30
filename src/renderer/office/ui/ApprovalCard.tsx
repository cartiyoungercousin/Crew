import { useState } from 'react';
import { Copy, CopyCheck } from 'lucide-react';
import type { PendingApproval } from '@shared/agent';
import {
  alwaysAllowButtonText,
  approvalCardQuestion,
  describeAlwaysAllowKey,
} from '@shared/approvalText';
import type { ApprovalDecision } from '@shared/events';
import { dangerSentence } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { copyText } from '../../shared/copyText';
import { Tip } from './Tip';
import { approveWord } from '../../shared/uiModeBoot';

interface Props {
  agentId: string;
  agentName: string;
  approval: PendingApproval;
  /** A terminal session's request: Allow once / Deny only (its own permission rules stay in the CLI) */
  terminal?: boolean;
}

export function ApprovalCard({ agentId, agentName, approval, terminal = false }: Props) {
  const [copied, setCopied] = useState(false);
  const answer = (decision: ApprovalDecision) => {
    void window.crew.answerApproval(agentId, approval.requestId, decision);
  };
  const { verb, subject } = approvalCardQuestion(approval);
  const key = approval.alwaysAllowKey;
  const danger = approval.dangerReason ? dangerSentence(approval.dangerReason) : '';
  const alwaysTitle =
    key !== null
      ? `Stop asking about this in this folder: ${describeAlwaysAllowKey(key)}. Take it back in Agent settings.`
      : 'Crew always asks about this one.';

  const copy = () => {
    void copyText(approval.target)
      .then((ok) => {
        if (!ok) return;
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1400);
      })
      .catch(() => undefined);
  };

  return (
    <div
      className="approval-card"
      data-danger={approval.dangerReason ? 'true' : undefined}
      data-terminal={terminal ? 'true' : undefined}
      aria-label={`${agentName} is waiting for you`}
    >
      <strong className="ac-ask">
        {subject === null ? (
          verb
        ) : (
          <>
            {verb} <code>{subject}</code>?
          </>
        )}
      </strong>

      {danger && (
        <p className="ac-danger" role="note">
          {danger}
        </p>
      )}

      <div
        className="ac-target"
        {...tip(
          `${terminal ? 'Terminal session · ' : ''}${approval.tool} in ${approval.workspace}`,
          {
            side: 'bottom',
          },
        )}
      >
        <code className="approval-target">{approval.target}</code>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={copy}
          aria-label={copied ? 'Copied' : 'Copy the full text'}
        >
          <Icon icon={copied ? CopyCheck : Copy} />
        </button>
      </div>

      <div className="ac-actions">
        <button type="button" className="allow" onClick={() => answer('allow_once')}>
          {approveWord()}
        </button>
        <button type="button" className="danger" onClick={() => answer('deny')}>
          Deny
        </button>
        {!terminal && (
          <Tip text={alwaysTitle} className="ac-always">
            <button
              type="button"
              className="link"
              disabled={key === null}
              onClick={() => answer('always_allow')}
            >
              {alwaysAllowButtonText(key)}
            </button>
          </Tip>
        )}
      </div>
    </div>
  );
}
