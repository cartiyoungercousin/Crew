import { useEffect, useRef, useState } from 'react';
import { FilePlus, FolderSearch, Plus } from 'lucide-react';
import type { MarkCandidate } from '@shared/deliverables/ipc';
import { agoText } from '@shared/deliverables/format';
import { Icon } from '../../../shared/theme/Icon';
import { useCurrentRoomId } from '../../../shared/roomStores';
import { failureText, markFile, pickFile, readCandidates } from './deliverableActions';
import { selectDeliverable } from './deliverablesState';

export function AddFileMenu({ now }: { now: number }) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<MarkCandidate[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const roomId = useCurrentRoomId();

  useEffect(() => {
    if (!open) return;
    let live = true;
    void readCandidates()
      .then((list) => {
        if (live) setChoices(list);
      })
      .catch(() => {
        if (live) setChoices([]);
      });
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      live = false;
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const mark = async (candidate: MarkCandidate) => {
    const result = await markFile(candidate.path, candidate.agentId, candidate.turnId);
    const failed = failureText(result);
    if (failed) {
      setProblem(failed);
      return;
    }
    if (result.ok && result.item) selectDeliverable(result.item.id);
    setOpen(false);
  };

  const browse = async () => {
    const result = await pickFile(roomId);
    const failed = failureText(result);
    if (failed) {
      setProblem(failed);
      return;
    }
    if (result.ok && result.item) {
      selectDeliverable(result.item.id);
      setOpen(false);
    }
  };

  return (
    <div className="dv-add" ref={root}>
      <button
        type="button"
        className="secondary compact"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="dv-add"
        onClick={() => {
          if (!open) {
            setChoices(null);
            setProblem(null);
          }
          setOpen(!open);
        }}
      >
        <Icon icon={Plus} />
        Add a file
      </button>
      {open && (
        <div className="dv-pop" role="dialog" aria-label="Add a file to Deliverables">
          <p className="dv-pop-title">Recent changes Crew did not pick up</p>
          {choices === null && <p className="dv-pop-note">Looking…</p>}
          {choices !== null && choices.length === 0 && (
            <p className="dv-pop-note">
              Nothing recent. Pictures, video, PDFs and new documents are picked up by themselves.
            </p>
          )}
          {choices !== null && choices.length > 0 && (
            <ul className="dv-pop-list">
              {choices.map((c) => (
                <li key={c.path}>
                  <button type="button" className="ghost dv-pop-row" onClick={() => void mark(c)}>
                    <Icon icon={FilePlus} />
                    <span className="dv-pop-main">
                      <span className="dv-pop-name">{c.relPath}</span>
                      <span className="dv-pop-sub">
                        {c.agentName}, {agoText(c.at, now)}
                      </span>
                    </span>
                    <span className="dv-pop-act">Mark</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {problem && (
            <p className="dv-pop-problem" role="alert">
              {problem}
            </p>
          )}
          <button
            type="button"
            className="secondary compact dv-pop-browse"
            onClick={() => void browse()}
          >
            <Icon icon={FolderSearch} />
            Choose a file…
          </button>
        </div>
      )}
    </div>
  );
}
