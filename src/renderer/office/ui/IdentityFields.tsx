import { useRef, useState, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import {
  AGENT_COLORS,
  MAX_NAME_LENGTH,
  MAX_ROLE_EDIT_LENGTH,
  type AgentState,
} from '@shared/agent';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { usePlayUi } from './audio/AudioUiContext';
import { saveIdentity } from './agentIdentity';
import type { InlineSaveResult } from './InlineEdit';

interface FieldProps {
  label: string;
  value: string;
  maxLength: number;
  allowEmpty?: boolean;
  placeholder?: string;
  onSave: (next: string) => Promise<InlineSaveResult>;
}

// A text field that saves when you press Enter or leave it, and puts the old text back on Escape.
function IdentityField({ label, value, maxLength, allowEmpty, placeholder, onSave }: FieldProps) {
  const [draft, setDraft] = useState(value);
  const [note, setNote] = useState<{ tone: 'warn' | 'error'; text: string } | null>(null);
  const [saved, setSaved] = useState(0);
  const busy = useRef(false);
  const playUi = usePlayUi();

  // Follow the saved value (another window, a rename from the chat header), adjusted while
  // rendering
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }

  const commit = async () => {
    const next = draft.trim();
    if (busy.current || next === value || (next === '' && !allowEmpty)) {
      if (next === '' && !allowEmpty) setDraft(value);
      return;
    }
    busy.current = true;
    try {
      const result = await onSave(next);
      if (result.ok) {
        setSaved((n) => n + 1);
        playUi('press');
        setNote(result.warning ? { tone: 'warn', text: result.warning } : null);
      } else {
        setNote({ tone: 'error', text: result.error });
      }
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="setting-row identity-row">
      <label className="setting-label" htmlFor={`identity-${label}`}>
        {label}
      </label>
      <div className="identity-field">
        <input
          id={`identity-${label}`}
          type="text"
          className="identity-input"
          data-saved={saved > 0 ? saved : undefined}
          value={draft}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commit();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft(value);
              e.currentTarget.blur();
            }
          }}
        />
        {note && (
          <span className="inline-note inline-note-flow" data-tone={note.tone} role="status">
            {note.text}
          </span>
        )}
      </div>
    </div>
  );
}

export function IdentityFields({
  agent,
  compact = false,
}: {
  agent: AgentState;
  compact?: boolean;
}) {
  const id = agent.config.id;
  const color = agent.config.color.toLowerCase();
  const playUi = usePlayUi();
  return (
    <div
      className={compact ? 'setting-block identity-compact' : 'setting-block'}
      data-testid="identity-fields"
    >
      {!compact && <h3 className="setting-title">Name and colour</h3>}
      <IdentityField
        label="Name"
        value={agent.config.name}
        maxLength={MAX_NAME_LENGTH}
        onSave={(next) => saveIdentity(id, { name: next })}
      />
      {!compact && (
        <IdentityField
          label="Role"
          value={agent.config.role}
          maxLength={MAX_ROLE_EDIT_LENGTH}
          allowEmpty
          placeholder="Add a role"
          onSave={(next) => saveIdentity(id, { role: next })}
        />
      )}
      <div className="setting-row identity-row">
        <span className="setting-label">Colour</span>
        <div className="swatches" role="group" aria-label="Accent colour">
          {AGENT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className="swatch"
              style={{ '--swatch': c } as CSSProperties}
              aria-label={`Colour ${c}`}
              aria-pressed={color === c.toLowerCase()}
              onClick={() => {
                if (color === c.toLowerCase()) return;
                void saveIdentity(id, { color: c }).then((r) => {
                  if (r.ok) playUi('press');
                });
              }}
            >
              <Icon icon={Check} size={14} stroke={3} />
            </button>
          ))}
          <label className="swatch custom" {...tip('Pick any colour')}>
            <input
              type="color"
              value={color}
              onChange={(e) => void saveIdentity(id, { color: e.target.value })}
              aria-label="Custom colour"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
