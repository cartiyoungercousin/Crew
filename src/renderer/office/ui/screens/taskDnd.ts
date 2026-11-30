import type { OfficeController } from '../../OfficeController';
import { agentStore } from '../../../shared/agentStore';
import { openTaskAssign } from './taskAssignDraft';
import { dropCheck } from './taskLogic';

export const TASK_DND_TYPE = 'application/x-crew-task';

let dragged: string | null = null;

export function startTaskDrag(event: DragEvent, taskId: string, preview?: Element): void {
  dragged = taskId;
  const dt = event.dataTransfer;
  if (!dt) return;
  dt.effectAllowed = 'copyMove';
  dt.setData(TASK_DND_TYPE, taskId);
  if (preview) dt.setDragImage(preview, 12, 12);
}

export function endTaskDrag(): void {
  dragged = null;
}

function isTaskDrag(event: DragEvent): boolean {
  return dragged !== null && Array.from(event.dataTransfer?.types ?? []).includes(TASK_DND_TYPE);
}

function overScene(event: DragEvent, stage: HTMLElement): boolean {
  const target = event.target;
  return (
    target === stage ||
    (target instanceof Element && target.closest('.canvas-host, .label-layer') !== null)
  );
}

export function installTaskDrop(stage: HTMLElement, office: OfficeController): () => void {
  const targetFor = (event: DragEvent): string | null => {
    if (!overScene(event, stage)) return null;
    const id = office.agentAtPoint(event.clientX, event.clientY);
    if (!id) return null;
    return dropCheck(agentStore.getAgent(id)).ok ? id : null;
  };

  const onDragOver = (event: DragEvent) => {
    if (!isTaskDrag(event)) return;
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
    if (!isTaskDrag(event)) return;
    const next = event.relatedTarget as Node | null;
    if (!next || !stage.contains(next)) office.highlightAgent(null);
  };

  const onDrop = (event: DragEvent) => {
    if (!isTaskDrag(event)) return;
    const id = targetFor(event);
    const taskId = dragged;
    office.highlightAgent(null);
    dragged = null;
    if (!id || !taskId) return;
    event.preventDefault();
    openTaskAssign({ taskId, agentId: id });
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
