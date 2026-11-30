import { useRef } from 'react';
import { Paperclip } from 'lucide-react';
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, formatBytes } from '@shared/attachments';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';

export function AttachButton({
  name,
  disabled,
  onFiles,
  compact,
}: {
  name: string;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={`ghost icon-button${compact ? ' compact' : ''} attach-button`}
        aria-label="Attach files"
        disabled={disabled}
        onClick={() => input.current?.click()}
        {...tip(
          `Attach files for ${name}: up to ${MAX_ATTACHMENTS}, ${formatBytes(MAX_ATTACHMENT_BYTES)} each. You can also drop or paste them. They stay on this computer.`,
        )}
      >
        <Icon icon={Paperclip} />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        data-testid="attach-input"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
