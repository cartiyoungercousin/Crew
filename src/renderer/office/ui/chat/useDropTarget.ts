import { useEffect, useRef, useState, type RefObject } from 'react';

const hasFiles = (event: DragEvent): boolean =>
  Array.from(event.dataTransfer?.types ?? []).includes('Files');

export function useDropTarget(
  ref: RefObject<HTMLElement | null>,
  onFiles: (files: File[]) => void,
  enabled = true,
): boolean {
  const [over, setOver] = useState(false);
  const callback = useRef(onFiles);
  useEffect(() => {
    callback.current = onFiles;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let depth = 0;
    const enter = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const dragOver = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const drop = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      setOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) callback.current(files);
    };
    el.addEventListener('dragenter', enter);
    el.addEventListener('dragleave', leave);
    el.addEventListener('dragover', dragOver);
    el.addEventListener('drop', drop);
    return () => {
      el.removeEventListener('dragenter', enter);
      el.removeEventListener('dragleave', leave);
      el.removeEventListener('dragover', dragOver);
      el.removeEventListener('drop', drop);
      setOver(false);
    };
  }, [ref, enabled]);
  return enabled && over;
}

// A paste that holds files and no text (a picture from the clipboard, a file copied in Explorer)
export function filesFromPaste(event: { clipboardData: DataTransfer | null }): File[] | null {
  const data = event.clipboardData;
  if (!data || data.files.length === 0) return null;
  if (data.getData('text/plain') !== '') return null;
  return Array.from(data.files);
}
