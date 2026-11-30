import { FileText, Image as ImageGlyph, X } from 'lucide-react';
import { splitAttachmentTrailer } from '@shared/attachments';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { thumbFor, type PendingFile } from './composerStore';
import { sizeText } from './composerStore';

interface ChipProps {
  name: string;
  size: string;
  image: boolean;
  thumb: string | null;
  title?: string;
  onRemove?: () => void;
}

function Chip({ name, size, image, thumb, title, onRemove }: ChipProps) {
  return (
    <li
      className="attach-chip"
      data-image={image ? 'true' : undefined}
      {...(title ? tip(title) : {})}
    >
      <span className="attach-thumb" aria-hidden="true">
        {thumb ? (
          <img src={thumb} alt="" draggable={false} />
        ) : (
          <Icon icon={image ? ImageGlyph : FileText} />
        )}
      </span>
      <span className="attach-name">{name}</span>
      <span className="attach-size">{size}</span>
      {onRemove && (
        <button
          type="button"
          className="attach-remove"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
        >
          <Icon icon={X} size={14} />
        </button>
      )}
    </li>
  );
}

export function DraftChips({
  files,
  onRemove,
}: {
  files: readonly PendingFile[];
  onRemove: (id: string) => void;
}) {
  if (files.length === 0) return null;
  return (
    <ul className="attach-chips" aria-label="Attached files">
      {files.map((f) => (
        <Chip
          key={f.id}
          name={f.name}
          size={sizeText(f)}
          image={f.image}
          thumb={f.thumb}
          onRemove={() => onRemove(f.id)}
        />
      ))}
    </ul>
  );
}

export function SplitMessage({ text }: { text: string }) {
  const { body, files } = splitAttachmentTrailer(text);
  if (files.length === 0) return <>{text}</>;
  return (
    <>
      {body}
      <ul className="attach-chips attach-chips-sent" aria-label="Attached files">
        {files.map((f) => (
          <Chip
            key={f.rel}
            name={f.name}
            size={f.sizeText}
            image={f.image}
            thumb={f.image ? (thumbFor(f.rel) ?? null) : null}
            title={f.rel}
          />
        ))}
      </ul>
    </>
  );
}
