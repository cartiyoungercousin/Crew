// The only file of the export window that talks to main

import type {
  ExportCopyResult,
  ExportFormat,
  ExportReadRequest,
  ExportReadResult,
  ExportSaveResult,
} from '@shared/historyExport/ipc';

export function readTurns(request: ExportReadRequest): Promise<ExportReadResult> {
  return window.crew.historyExport.read(request);
}

export function saveExport(
  format: ExportFormat,
  fileName: string,
  data: Uint8Array | string,
): Promise<ExportSaveResult> {
  return window.crew.historyExport.save({ format, fileName, data });
}

export function copyExportText(text: string): Promise<ExportCopyResult> {
  return window.crew.historyExport.copyText({ text });
}
