import { useLayoutEffect, useRef } from 'react';
import {
  FileText,
  Globe,
  Pencil,
  Search,
  SquareTerminal,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { HelperTranscript, HelperTranscriptItem } from '@shared/helperAgents';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';

const TOOL_ICONS: Record<string, LucideIcon> = {
  Read: FileText,
  NotebookRead: FileText,
  Write: Pencil,
  Edit: Pencil,
  MultiEdit: Pencil,
  NotebookEdit: Pencil,
  Bash: SquareTerminal,
  PowerShell: SquareTerminal,
  Grep: Search,
  Glob: Search,
  LS: Search,
  WebFetch: Globe,
  WebSearch: Globe,
  Agent: Users,
  Task: Users,
};

const STATUS_WORD = { running: 'running', ok: 'done', error: 'failed' } as const;

function ToolLine({ item }: { item: HelperTranscriptItem }) {
  const status = item.status ?? 'ok';
  const icon = TOOL_ICONS[item.tool ?? ''] ?? Wrench;
  const head = (
    <>
      <span className="ht-tool-icon" aria-hidden="true">
        <Icon icon={icon} size="sm" />
      </span>
      <span className="ht-tool-name">{item.tool}</span>
      {item.target && (
        <span className="ht-tool-target" {...tip(item.target)}>
          {item.target}
        </span>
      )}
      <span className="ht-tool-status" data-status={status}>
        {STATUS_WORD[status]}
      </span>
    </>
  );
  return (
    <li className="ht-item ht-tool" data-status={status} data-testid="helper-tool">
      {item.output ? (
        <details>
          <summary>{head}</summary>
          <pre className="ht-output">{item.output}</pre>
        </details>
      ) : (
        <div className="ht-tool-row">{head}</div>
      )}
    </li>
  );
}

export function HelperTranscriptView({
  transcript,
  leadName,
  compact = false,
  limit,
}: {
  transcript: HelperTranscript | null;
  leadName: string;
  compact?: boolean;
  limit?: number;
}) {
  const box = useRef<HTMLOListElement>(null);
  const atBottom = useRef(true);
  const items = transcript?.items ?? [];
  const shown = limit !== undefined ? items.slice(-limit) : items;
  const last = shown[shown.length - 1];
  const lastKey = last ? `${last.id}:${last.status ?? ''}:${shown.length}` : '';
  useLayoutEffect(() => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lastKey]);
  if (transcript === null) {
    return (
      <div className="ht-empty" aria-busy="true">
        <span className="skeleton" />
        <span className="skeleton skeleton-short" />
      </div>
    );
  }
  if (!transcript.found) {
    return (
      <p className="ht-empty muted small" data-testid="helper-transcript-missing">
        Its own transcript isn’t available here. What {leadName} says about it shows in {leadName}
        ’s chat.
      </p>
    );
  }
  if (shown.length === 0) {
    return <p className="ht-empty muted small">Nothing written yet.</p>;
  }
  return (
    <ol
      ref={box}
      className="ht-list"
      data-compact={compact ? 'true' : undefined}
      data-testid="helper-transcript"
      role="log"
      aria-live="polite"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      {!compact && (transcript.truncated || shown.length < items.length) && (
        <li className="ht-more muted small">Earlier steps are not shown.</li>
      )}
      {shown.map((item) =>
        item.kind === 'tool' ? (
          <ToolLine key={item.id} item={item} />
        ) : item.kind === 'prompt' ? (
          compact ? null : (
            <li key={item.id} className="ht-item ht-prompt">
              <span className="ht-from">From {leadName}</span>
              <div className="msg-text">{item.text}</div>
            </li>
          )
        ) : (
          <li key={item.id} className="ht-item ht-text">
            <div className="msg-text">{item.text}</div>
          </li>
        ),
      )}
    </ol>
  );
}
