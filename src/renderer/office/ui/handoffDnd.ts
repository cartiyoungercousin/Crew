import type { OfficeController } from '../OfficeController';
import { agentStore } from '../../shared/agentStore';
import { openHandoff } from './handoffDraft';
import { isHelperKey } from '@shared/helperAgents';

interface MessageDrag {
  fromId: string;
  text: string;
}

let dragged: MessageDrag | null = null;

export function startMessageDrag(
  event: DragEvent,
  fromId: string,
  text: string,
  preview?: Element,
) {
  dragged = { fromId, text };
  const dt = event.dataTransfer;
  if (!dt) return;
  dt.effectAllowed = 'copyMove';
  // Some browsers refuse to start a drag with no data
  dt.setData('text/plain', text.slice(0, 200));
  if (preview) dt.setDragImage(preview, 12, 12);
}

export function endMessageDrag(): void {
  dragged = null;
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

export function installHandoffDrop(
  stage: HTMLElement,
  office: OfficeController,
  getSelectedId: () => string | null,
): () => void {
  const targetFor = (event: DragEvent): string | null => {
    if (!dragged && !hasFiles(event)) return null;
    const id = office.agentAtPoint(event.clientX, event.clientY);
    if (!id) return null;
    if (dragged && id === dragged.fromId) return null;
    if (agentStore.getAgent(id)?.config.adapter === 'external') return null; // a terminal session cannot receive
    if (isHelperKey(id)) return null; // nor can a helper (it works for its lead)
    return id;
  };

  const onDragOver = (event: DragEvent) => {
    if (!dragged && !hasFiles(event)) return;
    const id = targetFor(event);
    office.highlightAgent(id);
    if (id) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    } else if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'none';
    }
  };

  const onDragLeave = (event: DragEvent) => {
    const next = event.relatedTarget as Node | null;
    if (!next || !stage.contains(next)) office.highlightAgent(null);
  };

  const onDrop = (event: DragEvent) => {
    const id = targetFor(event);
    office.highlightAgent(null);
    if (!id) return;
    event.preventDefault();
    if (dragged) {
      const { fromId, text } = dragged;
      dragged = null;
      openHandoff({ fromId, toId: id, content: text });
      return;
    }
    const file = event.dataTransfer?.files[0];
    if (!file) return;
    const path = window.crew.getPathForFile(file);
    if (!path) return; // not a real file
    const selected = getSelectedId();
    openHandoff({
      fromId: selected && selected !== id && agentStore.getAgent(selected) ? selected : null,
      toId: id,
      content: '',
      file: { path, name: file.name, size: file.size },
    });
  };

  stage.addEventListener('dragover', onDragOver);
  stage.addEventListener('dragleave', onDragLeave);
  stage.addEventListener('drop', onDrop);
  return () => {
    stage.removeEventListener('dragover', onDragOver);
    stage.removeEventListener('dragleave', onDragLeave);
    stage.removeEventListener('drop', onDrop);
    office.highlightAgent(null);
  };
}

// A file dropped anywhere else must not make the window navigate to it.
export function blockStrayDrops(): void {
  window.addEventListener('dragover', (event) => {
    if (event.defaultPrevented || !hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
  });
  window.addEventListener('drop', (event) => {
    if (!event.defaultPrevented && hasFiles(event)) event.preventDefault();
  });
}
