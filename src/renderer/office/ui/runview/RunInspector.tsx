import { useState } from 'react';
import {
  Check,
  ChevronRight,
  ClipboardCheck,
  FileDiff,
  Layers,
  MessageCircle,
  X,
} from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { SaveReplyButton } from '../deliverables/SaveReplyButton';
import { NODE_ICON } from './runIcons';
import { RunFileDiff } from './RunFileDiff';
import type { InspectorAction, InspectorItem, InspectorModel, Tone } from './inspectorModel';

interface Props {
  model: InspectorModel;
  reviewId: string | null;
  hint?: boolean;
  onAction: (action: InspectorAction) => void;
  onPickStep: (stepId: string) => void;
  onClose: () => void;
}

const TONE_WORDS: Record<Tone, string> = {
  good: 'Done',
  bad: 'Failed',
  warn: 'Needs a look',
  neutral: '',
  running: 'Running',
};

const ACTION_ICON = {
  chat: MessageCircle,
  diff: FileDiff,
  review: ClipboardCheck,
  expand: Layers,
} as const;

function ItemRow({ item, onPick }: { item: InspectorItem; onPick: (id: string) => void }) {
  return (
    <li>
      <button
        type="button"
        className="run-item"
        data-tone={item.tone}
        onClick={() => onPick(item.stepId)}
      >
        <span className="run-item-mark" data-tone={item.tone} aria-hidden="true">
          {item.tone === 'good' && <Icon icon={Check} />}
          {item.tone === 'bad' && <Icon icon={X} />}
        </span>
        <span className="run-item-label">{item.label}</span>
        {item.meta !== '' && <span className="run-item-meta">{item.meta}</span>}
        <Icon icon={ChevronRight} className="run-item-go" />
      </button>
    </li>
  );
}

export function RunInspector({
  model,
  reviewId,
  hint = false,
  onAction,
  onPickStep,
  onClose,
}: Props) {
  const [openDiff, setOpenDiff] = useState<string | null>(null);

  return (
    <aside className="run-insp" aria-label="Step details" data-tone={model.tone}>
      <header className="run-insp-head">
        <span className="run-insp-icon" data-tone={model.tone}>
          <Icon icon={NODE_ICON[model.icon]} />
        </span>
        <div className="run-insp-titles">
          <h3 className="run-insp-title">{model.heading}</h3>
          {(model.status !== '' || TONE_WORDS[model.tone] !== '') && (
            <p className="run-insp-status" data-tone={model.tone}>
              {model.status || TONE_WORDS[model.tone]}
            </p>
          )}
        </div>
        {!hint && (
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label="Close details"
            onClick={onClose}
          >
            <Icon icon={X} />
          </button>
        )}
      </header>

      <div className="run-insp-body">
        {hint && <p className="run-quiet run-insp-hint">Pick a step to see what it did.</p>}
        {model.paragraph && (
          <section className="run-insp-block">
            <h4 className="run-insp-label">{model.paragraph.label}</h4>
            <p className="run-insp-quote">{model.paragraph.text}</p>
          </section>
        )}

        {model.rows.length > 0 && (
          <dl className="run-rows">
            {model.rows.map((row, i) => (
              <div key={`${row.label}-${i}`} className="run-row" data-tone={row.tone}>
                <dt>{row.label}</dt>
                <dd className={row.mono ? 'run-mono' : undefined}>{row.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {model.list && model.list.items.length > 0 && (
          <section className="run-insp-block">
            <h4 className="run-insp-label">{model.list.title}</h4>
            <ul className="run-items">
              {model.list.items.map((item) => (
                <ItemRow key={item.stepId} item={item} onPick={onPickStep} />
              ))}
            </ul>
            {model.list.more > 0 && <p className="run-quiet">and {model.list.more} more</p>}
          </section>
        )}

        {model.files && (
          <section className="run-insp-block">
            <h4 className="run-insp-label">{model.files.title}</h4>
            <ul className="run-items">
              {model.files.paths.map((path) => (
                <li key={path}>
                  <button
                    type="button"
                    className="run-item"
                    aria-expanded={openDiff === path}
                    disabled={reviewId === null}
                    onClick={() => setOpenDiff(openDiff === path ? null : path)}
                  >
                    <Icon icon={FileDiff} className="run-item-lead" />
                    <span className="run-item-label run-mono">{path}</span>
                    {reviewId !== null && <Icon icon={ChevronRight} className="run-item-go" />}
                  </button>
                  {openDiff === path && reviewId !== null && (
                    <RunFileDiff key={reviewId + path} reviewId={reviewId} path={path} />
                  )}
                </li>
              ))}
            </ul>
            {model.files.more > 0 && <p className="run-quiet">and {model.files.more} more</p>}
            {reviewId === null && (
              <p className="run-quiet">There is no saved copy of this turn to compare against.</p>
            )}
          </section>
        )}

        {model.actions.length > 0 && (
          <div className="run-actions">
            {model.actions.map((action) => {
              const Glyph = ACTION_ICON[action.kind];
              if (action.kind === 'diff') {
                return (
                  <div key={action.kind} className="run-action-diff">
                    <button
                      type="button"
                      className="secondary compact run-action"
                      aria-expanded={openDiff === action.path}
                      onClick={() => setOpenDiff(openDiff === action.path ? null : action.path)}
                    >
                      <Icon icon={Glyph} />
                      {action.label}
                    </button>
                    {openDiff === action.path && reviewId !== null && (
                      <RunFileDiff
                        key={reviewId + action.path}
                        reviewId={reviewId}
                        path={action.path}
                      />
                    )}
                  </div>
                );
              }
              return (
                <button
                  key={action.kind}
                  type="button"
                  className="secondary compact run-action"
                  onClick={() => onAction(action)}
                >
                  <Icon icon={Glyph} />
                  {action.label}
                </button>
              );
            })}
          </div>
        )}
        {model.reply && (
          <div className="run-actions">
            <SaveReplyButton
              agentId={model.reply.agentId}
              target={{ turnId: model.reply.turnId }}
              className="secondary compact run-action"
            />
          </div>
        )}
      </div>
    </aside>
  );
}
