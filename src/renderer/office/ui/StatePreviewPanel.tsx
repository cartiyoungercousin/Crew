import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { VISUAL_STATES } from '@shared/agent';
import { stateText } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { StateBadge } from '../../shared/theme/StateBadge';
import { useDebugTools } from './debugFlag';
import { useOffice, useOfficeUi } from './useOffice';

// Debug panel (Settings > Show debug tools): pose a character in any state, no agent turn, no AI.
export function StatePreviewPanel() {
  const office = useOffice();
  const debug = useDebugTools();
  const { preview } = useOfficeUi();
  const [open, setOpen] = useState(false);
  if (!debug) return null;

  return (
    <section className="preview-panel" data-open={open}>
      <button
        type="button"
        className="ghost preview-toggle"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        State preview
        {preview && <span className="badge">{stateText(preview)}</span>}
        <Icon icon={ChevronDown} className="chevron" />
      </button>
      {open && (
        <div className="preview-body">
          <p className="muted small">Only the character changes. Nothing is sent to an agent.</p>
          <div className="preview-buttons">
            {VISUAL_STATES.map((state) => (
              <button
                key={state}
                type="button"
                className={`compact${state === preview ? '' : ' secondary'}`}
                onClick={() => office.setPreview(state)}
              >
                <StateBadge visual={state} />
                {stateText(state)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="secondary compact"
            disabled={preview === null}
            onClick={() => office.setPreview(null)}
          >
            Clear preview
          </button>
        </div>
      )}
    </section>
  );
}
