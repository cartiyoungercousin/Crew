import { useState } from 'react';
import { Check, Copy, CopyCheck, X } from 'lucide-react';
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
  const [answered, setAnswered] = useState<ApprovalDecision | null>(null);
  const answer = (decision: ApprovalDecision) => {
    if (answered) return;
    setAnswered(decision);
    void Promise.resolve(window.crew.answerApproval(agentId, approval.requestId, decision)).catch(
      () => setAnswered(null),
    );
  };
  const { verb, subject } = approvalCardQuestion(approval);
  const key = approval.alwaysAllowKey;
  const danger = approval.dangerReason ? dangerSentence(approval.dangerReason) : '';
  const alwaysTitle =
    key !== null
      ? `Stop asking about this in this folder: ${describeAlwaysAllowKey(key)}. Take it back in Agent settings.`
      : 'Crew asks about this kind every time, even in Auto, so it has no Always allow.';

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
      data-answered={answered ? (answered === 'deny' ? 'deny' : 'allow') : undefined}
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
        <button
          type="button"
          className="allow"
          disabled={answered !== null}
          onClick={() => answer('allow_once')}
        >
          {approveWord()}
        </button>
        <button
          type="button"
          className="danger"
          disabled={answered !== null}
          onClick={() => answer('deny')}
        >
          Deny
        </button>
        {!terminal && key !== null && (
          <Tip text={alwaysTitle} className="ac-always">
            <button
              type="button"
              className="link"
              disabled={answered !== null}
              onClick={() => answer('always_allow')}
            >
              {alwaysAllowButtonText(key)}
            </button>
          </Tip>
        )}
        {/* a kind Crew never remembers: a plain line saying so, not a dead button that looks broken */}
        {!terminal && key === null && <p className="ac-always-never">{alwaysTitle}</p>}
      </div>

      {answered && (
        <p className="ac-answered" role="status">
          <Icon icon={answered === 'deny' ? X : Check} />
          {answered === 'deny'
            ? 'Denied'
            : answered === 'always_allow'
              ? 'Allowed, and remembered'
              : 'Allowed'}
        </p>
      )}
    </div>
  );
}
