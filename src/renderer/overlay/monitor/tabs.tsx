// The five tabs of the drawer.

import { useEffect, useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import {
  approvalSummary,
  compactTokens,
  formatClock,
  hoverCardModel,
  pendingApprovalsOldestFirst,
  tailLines,
  usageRows,
  usageTotals,
  waitedMs,
} from '@shared/monitor';
import type { ReviewDiffResult, ReviewItem } from '@shared/review';
import { limitText } from '@shared/sessionMonitor';
import { agoText, type TimelineEntry } from '@shared/timeline';
import { parseUnifiedDiff, previewLines, type DiffFile } from '@shared/unifiedDiff';
import { stateText } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { StateBadge } from '../../shared/theme/StateBadge';
import { semanticState } from '../../shared/theme/tokens';
import { useClock } from '../../shared/useClock';
import { usePendingReviews } from '../../shared/utilityStores';
import { ApprovalCard } from '../../office/ui/ApprovalCard';
import { errorMessage } from '../../office/ui/format';
import {
  AgentDot,
  ContextMeter,
  OutputLines,
  TestMark,
  TodoChecklist,
  TodoProgress,
  isTerminal,
} from './parts';

const nameOf = (agents: readonly AgentState[], id: string): string =>
  agents.find((a) => a.config.id === id)?.config.name ?? 'Removed agent';

function shortPath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.slice(-2).join('/');
}

function Empty({ children }: { children: string }) {
  return <p className="mn-empty">{children}</p>;
}

export function NowTab({ agent }: { agent: AgentState | null }) {
  const now = useClock(agent !== null && agent.pendingApprovals.length > 0);
  if (!agent) return <Empty>No agents in the office yet.</Empty>;
  const m = hoverCardModel(agent);
  const terminal = isTerminal(agent);
  const tail = agent.outputTail ? tailLines(agent.outputTail.tail, 40, 400) : [];
  return (
    <div className="mn-now">
      <div className="mn-now-head">
        <span className="mn-state" data-semantic={semanticState(agent.visual)}>
          <StateBadge visual={agent.visual} size="sm" />
          {stateText(agent.visual)}
          {m.waitingSince !== null && (
            <span className="mn-wait">{formatClock(waitedMs(m.waitingSince, now))}</span>
          )}
        </span>
        <span className="mn-action">{agent.label}</span>
      </div>
      {m.task && (
        <p className="mn-task">
          <span className="mn-section">Task</span> {m.task}
        </p>
      )}
      {agent.pendingApprovals.map((approval) => (
        <ApprovalCard
          key={approval.requestId}
          agentId={agent.config.id}
          agentName={agent.config.name}
          approval={approval}
          terminal={terminal}
        />
      ))}
      {agent.subagents.length > 0 && (
        <div className="mn-block">
          <span className="mn-section">Helpers</span>
          <ul className="mn-plain">
            {agent.subagents.map((s) => (
              <li key={s.id}>
                {s.description} <span className="mn-dim">· {s.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {agent.todos.length > 0 && (
        <div className="mn-block">
          <span className="mn-section">To-do</span>
          <TodoProgress todos={agent.todos} />
          <TodoChecklist todos={agent.todos} />
        </div>
      )}
      {agent.outputTail ? (
        <OutputLines lines={tail} tool={agent.outputTail.tool} isError={agent.outputTail.isError} />
      ) : (
        <p className="mn-empty">No output yet.</p>
      )}
      <div className="mn-stats">
        <TestMark test={m.test} command={m.testCommand} />
        {m.context && <ContextMeter context={m.context} />}
        {m.tokens && <span className="mn-tokens">{m.tokens}</span>}
      </div>
    </div>
  );
}

function useDiff(reviewId: string | null): ReviewDiffResult | 'loading' | null {
  const [state, setState] = useState<{ id: string; result: ReviewDiffResult } | null>(null);
  useEffect(() => {
    if (reviewId === null) return;
    let cancelled = false;
    // The one read-only review call the overlay makes (the list is fixed in zeroAppAiCalls.test.ts)
    const request = window.crew.getReviewDiff(reviewId);
    request
      .then((result) => {
        if (!cancelled) setState({ id: reviewId, result });
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setState({ id: reviewId, result: { ok: false, error: errorMessage(error) } });
      });
    return () => {
      cancelled = true;
    };
  }, [reviewId]);
  if (reviewId === null) return null;
  return state?.id === reviewId ? state.result : 'loading';
}

const PREVIEW_LINES = 40;

function DiffPreview({ file }: { file: DiffFile }) {
  const { rows, more } = previewLines(file, PREVIEW_LINES);
  if (file.binary) return <p className="mn-empty">Binary file, not shown.</p>;
  if (rows.length === 0) return <p className="mn-empty">No text changes.</p>;
  return (
    <div className="mn-diff" role="group" aria-label={`Changes in ${file.path}`} tabIndex={0}>
      {rows.map((row, i) =>
        'hunk' in row ? (
          <div key={i} className="mn-diff-hunk">
            {row.hunk}
          </div>
        ) : (
          <div key={i} className="mn-diff-line" data-kind={row.kind}>
            <span className="mn-diff-no">{row.newNo ?? row.oldNo ?? ''}</span>
            <span className="mn-diff-text">
              {row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' '}
              {row.text}
            </span>
          </div>
        ),
      )}
      {more > 0 && <div className="mn-diff-more">{more} more lines in the review desk</div>}
    </div>
  );
}

function ReviewPreview({ review }: { review: ReviewItem }) {
  const diff = useDiff(review.id);
  const files = useMemo(
    () => (diff && diff !== 'loading' && diff.ok ? parseUnifiedDiff(diff.text) : []),
    [diff],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const current = files.find((f) => f.path === picked) ?? files[0] ?? null;
  if (diff === 'loading' || diff === null) return <p className="mn-empty">Loading the diff…</p>;
  if (!diff.ok)
    return (
      <>
        <ul className="mn-plain">
          {review.files.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="mn-empty">No saved copy of this turn, so there is no diff to preview.</p>
      </>
    );
  return (
    <>
      <div className="mn-filelist" role="tablist" aria-label="Changed files">
        {diff.files.map((f) => (
          <button
            key={f.path}
            type="button"
            role="tab"
            className="mn-file"
            aria-selected={current?.path === f.path}
            data-status={f.status}
            onClick={() => setPicked(f.path)}
          >
            <span className="mn-file-name">{shortPath(f.path)}</span>
            {!f.binary && (
              <span className="mn-file-count">
                +{f.additions ?? 0} -{f.deletions ?? 0}
              </span>
            )}
          </button>
        ))}
      </div>
      {current ? <DiffPreview file={current} /> : <p className="mn-empty">No text changes.</p>}
      {(diff.truncated || diff.omitted.length > 0) && (
        <p className="mn-empty">Some of the diff is cut. The review desk has the rest.</p>
      )}
    </>
  );
}

// Files this turn changed, plus the finished turns waiting for review with a quick diff preview.
export function ChangesTab({ agent }: { agent: AgentState | null }) {
  const reviews = usePendingReviews();
  const [open, setOpen] = useState<string | null>(null);
  const now = useClock(true, 30_000);
  if (!agent) return <Empty>No agents in the office yet.</Empty>;
  const mine = reviews.filter((r) => r.agentId === agent.config.id);
  const files = [...new Set(agent.filesWritten.map((p) => p.replace(/\\/g, '/')))];
  return (
    <div className="mn-changes">
      <div className="mn-block">
        <span className="mn-section">This turn</span>
        {files.length === 0 ? (
          <p className="mn-empty">No files changed yet.</p>
        ) : (
          <ul className="mn-plain mn-mono">
            {files.map((f) => (
              <li key={f} title={f}>
                {shortPath(f)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mn-block">
        <span className="mn-section">Ready for review</span>
        {mine.length === 0 ? (
          <p className="mn-empty">Nothing finished is waiting.</p>
        ) : (
          mine.map((review) => (
            <div key={review.id} className="mn-review" data-open={open === review.id}>
              <button
                type="button"
                className="mn-review-row"
                aria-expanded={open === review.id}
                onClick={() => setOpen(open === review.id ? null : review.id)}
              >
                <span className="mn-review-title">{review.title || 'A finished turn'}</span>
                <span className="mn-dim">
                  {review.files.length} {review.files.length === 1 ? 'file' : 'files'} ·{' '}
                  {agoText(review.createdAt, now)}
                </span>
              </button>
              {open === review.id && <ReviewPreview review={review} />}
            </div>
          ))
        )}
        {mine.length > 0 && (
          <button
            type="button"
            className="secondary compact mn-office-link"
            onClick={() => void window.crew.focusOffice()}
          >
            <Icon icon={ExternalLink} />
            Accept or send back in the office
          </button>
        )}
      </div>
    </div>
  );
}

// every pending approval of every agent and terminal session, the longest wait first.
export function ApprovalsTab({ agents }: { agents: readonly AgentState[] }) {
  const pending = pendingApprovalsOldestFirst(agents);
  const now = useClock(pending.length > 0);
  if (pending.length === 0) return <Empty>Nothing is waiting for you.</Empty>;
  return (
    <div className="mn-approvals">
      {pending.map((p) => (
        <div key={p.approval.requestId} className="mn-approval">
          <div className="mn-approval-head">
            <AgentDot color={p.color} />
            <strong className="mn-name">{p.name}</strong>
            {p.terminal && <span className="terminal-badge">&gt;_</span>}
            <span className="mn-dim">{approvalSummary(p.approval)}</span>
            <span className="mn-wait">{formatClock(waitedMs(p.approval.ts, now))}</span>
          </div>
          <ApprovalCard
            agentId={p.agentId}
            agentName={p.name}
            approval={p.approval}
            terminal={p.terminal}
          />
        </div>
      ))}
    </div>
  );
}

export function UsageTab({ agents }: { agents: readonly AgentState[] }) {
  if (agents.length === 0) return <Empty>No agents in the office yet.</Empty>;
  const rows = usageRows(agents);
  const totals = usageTotals(rows);
  return (
    <table className="mn-usage">
      <thead>
        <tr>
          <th scope="col">Agent</th>
          <th scope="col">Turns</th>
          <th scope="col" title="Fresh input and cache writes">
            New
          </th>
          <th scope="col" title="Context re-read from the cache">
            Cached
          </th>
          <th scope="col">Context</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const agent = agents.find((a) => a.config.id === row.agentId);
          return (
            <tr key={row.agentId}>
              <th scope="row">
                <div className="mn-usage-cell">
                  <span className="mn-usage-who">
                    <AgentDot color={row.color} />
                    <span className="mn-name">{row.name}</span>
                    {row.terminal && <span className="terminal-badge">&gt;_</span>}
                  </span>
                  {row.model && <span className="mn-dim">{row.model}</span>}
                  {agent?.limit && (
                    <span className="mn-limit" data-status={agent.limit.status}>
                      {limitText(agent.limit, agent.limit.ts)}
                    </span>
                  )}
                </div>
              </th>
              <td>{row.turns}</td>
              <td>{compactTokens(row.newTokens)}</td>
              <td>{compactTokens(row.cachedTokens)}</td>
              <td>
                {row.context ? (
                  <ContextMeter context={row.context} />
                ) : (
                  <span className="mn-dim">-</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">All agents</th>
          <td>{totals.turns}</td>
          <td>{compactTokens(totals.newTokens)}</td>
          <td>{compactTokens(totals.cachedTokens)}</td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

const clock = (ts: number): string => {
  const d = new Date(ts);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

const MAX_TIMELINE_ROWS = 80;

/** Recent events, one template line each, newest first. `only` limits it to one agent. */
export function TimelineTab({
  agents,
  entries,
  only,
}: {
  agents: readonly AgentState[];
  entries: readonly TimelineEntry[];
  only: string | null;
}) {
  const shown = (only === null ? entries : entries.filter((e) => e.agentId === only)).slice(
    0,
    MAX_TIMELINE_ROWS,
  );
  if (shown.length === 0) return <Empty>Nothing has happened yet.</Empty>;
  return (
    <ol className="mn-timeline">
      {shown.map((e) => {
        const agent = agents.find((a) => a.config.id === e.agentId);
        return (
          <li key={`${e.agentId}:${e.id}`} data-tone={e.tone} data-kind={e.kind}>
            <span className="mn-time">{clock(e.ts)}</span>
            {agent && <AgentDot color={agent.config.color} />}
            <span className="mn-event">
              <strong className="mn-name">{nameOf(agents, e.agentId)}</strong> {e.text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
