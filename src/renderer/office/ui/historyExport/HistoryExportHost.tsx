import { Presence } from '../Presence';
import { HistoryExportModal } from './HistoryExportModal';
import { closeHistoryExport, useHistoryExport } from './exportState';

/** Renders the export window while the shared "open" flag is set (mounted once in App.tsx) */
export function HistoryExportHost() {
  const { open, target, openCount } = useHistoryExport();
  return (
    <Presence show={open} panel>
      {open && target && (
        <HistoryExportModal
          key={openCount}
          target={target}
          openCount={openCount}
          onClose={closeHistoryExport}
        />
      )}
    </Presence>
  );
}
