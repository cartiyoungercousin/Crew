import { ClipboardPlus } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { openRequestDialog } from './requestDialogState';

export function RequestButton() {
  return (
    <button
      type="button"
      className="compact"
      aria-haspopup="dialog"
      data-testid="dr-open"
      onClick={openRequestDialog}
    >
      <Icon icon={ClipboardPlus} />
      Request a deliverable
    </button>
  );
}
