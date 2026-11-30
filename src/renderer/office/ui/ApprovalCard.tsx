import { useEffect, useRef, useState } from 'react';
import { Check, Copy, CopyCheck, X } from 'lucide-react';
import type { PendingApproval } from '@shared/agent';
import {
  alwaysAllowButtonText,
  approvalCardQuestion,
  describeAlwaysAllowKey,
  showHidden,
  toolLabel,
} from '@shared/approvalText';
import type { ApprovalDecision } from '@shared/events';
import { dangerSentence } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { copyText } from '../../shared/copyText';
import { useAnswersSettling, windowAnswerGate } from '../../shared/answerGate';
import { Tip } from './Tip';
import { approveWord } from '../../shared/uiModeBoot';

interface Props {
  agentId: string;
  agentName: string;
  approval: PendingApproval;
  terminal?: boolean;
}

export function ApprovalCard({ agentId, agentName, approval, terminal = false }: Props) {
  const [copied, setCopied] = useState<'target' | 'detail' | null>(null);
  const [answered, setAnswered] = useState<ApprovalDecision | null>(null);
  const held = useAnswersSettling();
  const answeredRef = useRef(false);
  useEffect(
    () => () => {
      if (!answeredRef.current) windowAnswerGate.hold();
    },
    [],
  );
  const answer = (decision: ApprovalDecision) => {
    if (answered || !windowAnswerGate.answer(approval.requestId)) return;
    answeredRef.current = true;
    setAnswered(decision);
    void Promise.resolve(window.crew.answerApproval(agentId, approval.requestId, decision)).catch(
      () => {
        windowAnswerGate.release(approval.requestId);
        answeredRef.current = false;
        setAnswered(null);
      },
    );
  };
  const { verb, subject } = approvalCardQuestion(approval);
  const key = approval.alwaysAllowKey;
  const danger = approval.dangerReason ? dangerSentence(approval.dangerReason) : '';
  const alwaysTitle =
    key !== null
      ? `Stop asking about this in this folder: ${describeAlwaysAllowKey(key)}. Take it back in Agent settings.`
      : 'Crew asks about this kind every time, even in Auto, so it has no Always allow.';

  const copy = (which: 'target' | 'detail') => {
    void copyText(which === 'target' ? approval.target : (approval.detail ?? ''))
      .then((ok) => {
        if (!ok) return;
        setCopied(which);
        window.setTimeout(() => setCopied(null), 1400);
      })
      .catch(() => undefined);
  };
  const where = `${terminal ? 'Terminal session · ' : ''}${approval.tool} in ${approval.workspace}`;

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

      {(approval.target !== '' || !approval.detail) && (
        <div className="ac-target" {...tip(where, { side: 'bottom' })}>
          <code className="approval-target">
            {approval.target !== '' ? showHidden(approval.target) : toolLabel(approval.tool)}
          </code>
          {approval.target !== '' && (
            <button
              type="button"
              className="ghost icon-button compact"
              onClick={() => copy('target')}
              aria-label={copied === 'target' ? 'Copied' : 'Copy the full text'}
            >
              <Icon icon={copied === 'target' ? CopyCheck : Copy} />
            </button>
          )}
        </div>
      )}

      {approval.detail && (
        <div className="ac-detail">
          {/* the tooltip is on the heading: over the text it would cover Allow and Deny while the user reads */}
          <span className="ac-detail-head" {...tip(where, { side: 'top' })}>
            What it will do
          </span>
          <pre className="ac-detail-text" tabIndex={0}>
            {showHidden(approval.detail)}
          </pre>
          <button
            type="button"
            className="ghost icon-button compact"
            onClick={() => copy('detail')}
            aria-label={copied === 'detail' ? 'Copied' : 'Copy this text'}
          >
            <Icon icon={copied === 'detail' ? CopyCheck : Copy} />
          </button>
        </div>
      )}

      <div className="ac-actions">
        <button
          type="button"
          className="allow"
          disabled={answered !== null || held}
          onClick={() => answer('allow_once')}
        >
          {approveWord()}
        </button>
        <button
          type="button"
          className="danger"
          disabled={answered !== null || held}
          onClick={() => answer('deny')}
        >
          Deny
        </button>
        {!terminal && key !== null && (
          <Tip text={alwaysTitle} className="ac-always">
            <button
              type="button"
              className="link"
              disabled={answered !== null || held}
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
