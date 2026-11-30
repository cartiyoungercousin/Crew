import { CircleAlert } from 'lucide-react';
import { sliceWhole } from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';

const MAX_SHOWN = 400;

export function ActionNote({ text, lines }: { text: string; lines?: readonly string[] }) {
  const clean = text
    .replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    .replace(/^Error:\s*/i, '')
    .trim();
  const shown =
    clean.length > MAX_SHOWN ? `${sliceWhole(clean, MAX_SHOWN - 1).trimEnd()}…` : clean;
  return (
    <div className="error-note" role="alert">
      <Icon icon={CircleAlert} size="md" />
      <div className="error-note-text">
        <span>{shown}</span>
        {lines && lines.length > 0 && (
          <ul className="rv-conflicts">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
