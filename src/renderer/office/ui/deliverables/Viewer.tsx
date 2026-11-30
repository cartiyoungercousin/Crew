import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  Clipboard,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileLock,
  FileQuestion,
  FileWarning,
  FileX,
  FolderOpen,
  GitBranch,
  MessageSquare,
  Pin,
  PinOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { KIND_NAME, type DeliverableItem, type DeliverableView } from '@shared/deliverables/types';
import { agoText, engineChip, sizeText } from '@shared/deliverables/format';
import { languageOf } from '@shared/deliverables/highlight';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { openRunView } from '../runview/runViewState';
import {
  copyContents,
  copyPath,
  failureText,
  openWithDefaultApp,
  readView,
  setHidden,
  setPinned,
  setViewed,
  showInFolder,
} from './deliverableActions';
import { ImageView } from './ImageView';
import { AudioView, ExternalView, HtmlView, PdfView, VideoView } from './MediaViews';
import { CsvView, MarkdownView, TextView } from './TextViews';
import { iconOf } from './kindIcons';

interface Props {
  item: DeliverableItem;
  now: number;
  /** Open an agent's chat (when that agent is still here) */
  onOpenChat: (agentId: string) => void;
  /** Close the viewer (back to the gallery or list) */
  onClose: () => void;
}

const MISSING_ICON: Record<string, LucideIcon> = {
  missing: FileX,
  blocked: FileLock,
  unreadable: FileWarning,
  unknown: FileQuestion,
};

function PathBreaks({ path }: { path: string }) {
  const parts = path.split(/(?<=[\\/])/);
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && <wbr />}
        </span>
      ))}
    </>
  );
}

const MISSING_TEXT: Record<string, { title: string; body: string }> = {
  missing: {
    title: 'File moved or deleted',
    body: 'Crew points at the file where the agent left it, and it is not there now. Nothing was copied, so there is nothing to show. If you moved it, ask the agent to write it again.',
  },
  blocked: {
    title: 'Crew will not open this file',
    body: 'It is not inside one of your project folders any more, or a link leads out of them. Deliverables are only read from your projects.',
  },
  unreadable: {
    title: 'This file cannot be read',
    body: 'Another program may have it locked. Try again in a moment, or open it with your default app.',
  },
  unknown: {
    title: 'This item is gone',
    body: 'It was removed from the list.',
  },
};

function Body({
  item,
  view,
  onOpen,
  onReveal,
}: {
  item: DeliverableItem;
  view: DeliverableView | null;
  onOpen: () => void;
  onReveal: () => void;
}): ReactNode {
  if (view === null) {
    return (
      <div className="dv-loading" aria-busy="true">
        <span className="dv-skeleton" />
        <span className="dv-skeleton dv-skeleton-short" />
        <span className="dv-skeleton" />
      </div>
    );
  }
  if (!view.ok) {
    const text = MISSING_TEXT[view.code] ?? MISSING_TEXT['unknown']!;
    return (
      <div className="dv-notice" role="status">
        <span className="dv-notice-mark" aria-hidden="true">
          <Icon icon={MISSING_ICON[view.code] ?? FileQuestion} size="md" />
        </span>
        <p className="dv-notice-title">{text.title}</p>
        <p className="dv-notice-body">{text.body}</p>
        <p className="dv-notice-path">
          <PathBreaks path={item.path} />
        </p>
      </div>
    );
  }
  if (view.mode === 'external')
    return <ExternalView item={item} onOpen={onOpen} onReveal={onReveal} />;
  if (view.mode === 'text') {
    const note = view.truncated ? (
      <p className="dv-truncated">
        This file is large: the first part is shown. Open it to read all of it.
      </p>
    ) : null;
    switch (item.viewer) {
      case 'markdown':
        return (
          <div className="dv-scroll">
            <MarkdownView text={view.text} />
            {note}
          </div>
        );
      case 'csv':
        return (
          <div className="dv-scroll dv-scroll-wide">
            <CsvView text={view.text} />
            {note}
          </div>
        );
      case 'json':
        return (
          <div className="dv-scroll">
            <TextView text={view.text} kind="json" />
            {note}
          </div>
        );
      default:
        return (
          <div className="dv-scroll">
            <TextView text={view.text} kind="text" />
            {note}
          </div>
        );
    }
  }
  switch (item.viewer) {
    case 'image':
      return <ImageView key={view.url} url={view.url} alt={item.title} />;
    case 'video':
      return <VideoView key={view.url} url={view.url} onOpen={onOpen} />;
    case 'audio':
      return <AudioView key={view.url} url={view.url} item={item} onOpen={onOpen} />;
    case 'pdf':
      return <PdfView key={view.url} url={view.url} title={item.title} />;
    case 'html':
      return <HtmlView key={view.url} url={view.url} title={item.title} />;
    default:
      return <ExternalView item={item} onOpen={onOpen} onReveal={onReveal} />;
  }
}

export function Viewer({ item, now, onOpenChat, onClose }: Props) {
  const agents = useAgents();
  const agent = agents.find((a) => a.config.id === item.agentId);
  const [view, setView] = useState<DeliverableView | null>(null);
  const [note, setNote] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);

  // the file again when another item is picked, or when an agent writes this one again
  useEffect(() => {
    let live = true;
    void readView(item.id)
      .then((v) => {
        if (live) setView(v);
      })
      .catch(() => {
        if (live) setView({ ok: false, code: 'unreadable' });
      });
    return () => {
      live = false;
    };
  }, [item.id, item.updatedAt]);

  // opening it is what marks it seen (once per opening
  const newOnOpen = useRef(item.unseen && !item.hidden);
  useEffect(() => {
    if (!newOnOpen.current) return;
    const timer = window.setTimeout(() => void setViewed(item.id, true), 350);
    return () => window.clearTimeout(timer);
  }, [item.id]);

  // a note on an action fades by itself
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 3200);
    return () => window.clearTimeout(timer);
  }, [note]);

  const run = useCallback(async (act: () => Promise<{ ok: boolean }>, done?: string) => {
    const result = (await act().catch(() => ({
      ok: false,
      error: 'That did not work.',
    }))) as Parameters<typeof failureText>[0];
    const failed = failureText(result);
    if (failed) setNote({ text: failed, tone: 'warn' });
    else if (done) setNote({ text: done, tone: 'ok' });
  }, []);

  const open = useCallback(() => void run(() => openWithDefaultApp(item.id)), [run, item.id]);
  const reveal = useCallback(() => void run(() => showInFolder(item.id)), [run, item.id]);
  const text =
    item.viewer === 'markdown' ||
    item.viewer === 'text' ||
    item.viewer === 'csv' ||
    item.viewer === 'json';
  const Glyph = iconOf(item);
  const language = languageOf(item.ext);

  return (
    <section
      className="dv-viewer"
      aria-label={`Deliverable: ${item.title}`}
      data-testid="dv-viewer"
    >
      <header className="dv-vhead">
        <div className="dv-vtitle-row">
          <span className="dv-vmark" data-kind={item.kind} aria-hidden="true">
            <Icon icon={Glyph} />
          </span>
          <h2 className="dv-vtitle">{item.title}</h2>
          <button
            type="button"
            className="ghost icon-button compact dv-vclose"
            aria-label="Close the viewer"
            onClick={onClose}
            {...tip('Close', { kbd: 'Esc' })}
          >
            <Icon icon={X} />
          </button>
        </div>
        <p className="dv-vmeta">
          <span className="dv-chip" data-kind={item.kind}>
            {KIND_NAME[item.kind]}
          </span>
          <span className="dv-vwho">
            <i
              className="dv-agent-dot"
              style={agent ? { background: agent.config.color } : undefined}
              aria-hidden="true"
            />
            {item.agentName}
          </span>
          {item.engine !== '' && <span className="dv-vengine">{engineChip(item.engine)}</span>}
          {item.project !== '' && <span>{item.project}</span>}
          <time dateTime={new Date(item.updatedAt).toISOString()}>
            {agoText(item.updatedAt, now)}
          </time>
          <span>{sizeText(item.size)}</span>
          {language && item.viewer !== 'markdown' && <span className="dv-vlang">{language}</span>}
        </p>
        <p className="dv-vpath" title={item.path}>
          {item.source === 'reply' ? 'Saved reply, kept by Crew' : item.relPath}
        </p>
        <div className="dv-actions" role="toolbar" aria-label="Actions">
          <button
            type="button"
            className="secondary compact"
            onClick={open}
            disabled={item.missing}
          >
            <Icon icon={ExternalLink} />
            Open
          </button>
          <button
            type="button"
            className="secondary compact"
            onClick={reveal}
            disabled={item.missing}
          >
            <Icon icon={FolderOpen} />
            Show in folder
          </button>
          <button
            type="button"
            className="secondary compact"
            onClick={() => void run(() => copyPath(item.id), 'Path copied')}
          >
            <Icon icon={Copy} />
            Copy path
          </button>
          {text && (
            <button
              type="button"
              className="secondary compact"
              disabled={item.missing}
              onClick={() => void run(() => copyContents(item.id), 'Contents copied')}
            >
              <Icon icon={Clipboard} />
              Copy contents
            </button>
          )}
          <span className="dv-bar-sep" aria-hidden="true" />
          <button
            type="button"
            className="ghost compact"
            aria-pressed={item.pinned}
            onClick={() => void run(() => setPinned(item.id, !item.pinned))}
          >
            <Icon icon={item.pinned ? PinOff : Pin} />
            {item.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button
            type="button"
            className="ghost compact"
            onClick={() => void run(() => setViewed(item.id, item.unseen))}
          >
            <Icon icon={item.unseen ? Check : Eye} />
            {item.unseen ? 'Mark viewed' : 'Mark unread'}
          </button>
          <button
            type="button"
            className="ghost compact"
            onClick={() => void run(() => setHidden(item.id, !item.hidden))}
          >
            <Icon icon={item.hidden ? Eye : EyeOff} />
            {item.hidden ? 'Unhide' : 'Hide'}
          </button>
          <span className="dv-bar-sep" aria-hidden="true" />
          {item.turnId !== '' && item.agentId !== '' && (
            <button
              type="button"
              className="ghost compact"
              data-testid="dv-jump-turn"
              onClick={() => openRunView({ agentId: item.agentId, turnId: item.turnId })}
              {...tip('See what the agent did to make this, step by step')}
            >
              <Icon icon={GitBranch} />
              View the turn
            </button>
          )}
          {agent && (
            <button
              type="button"
              className="ghost compact"
              onClick={() => onOpenChat(item.agentId)}
            >
              <Icon icon={MessageSquare} />
              Chat
            </button>
          )}
          {note && (
            <span className="dv-note" data-tone={note.tone} role="status">
              {note.text}
            </span>
          )}
        </div>
      </header>
      <div className="dv-vbody" data-viewer={item.viewer}>
        <Body item={item} view={view} onOpen={open} onReveal={reveal} />
      </div>
    </section>
  );
}
