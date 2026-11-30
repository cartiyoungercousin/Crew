import { useEffect, useRef, useState } from 'react';

export function dragHasFiles(types: readonly string[] | undefined): boolean {
  return types !== undefined && types.includes('Files');
}

export function useFolderDrop(enabled: boolean, onFolder: (path: string) => void): boolean {
  const [over, setOver] = useState(false);
  const handler = useRef(onFolder);
  useEffect(() => {
    handler.current = onFolder;
  });

  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    const types = (e: DragEvent) => (e.dataTransfer ? Array.from(e.dataTransfer.types) : []);
    const onEnter = (e: DragEvent) => {
      if (!dragHasFiles(types(e))) return;
      depth++;
      setOver(true);
    };
    const onOver = (e: DragEvent) => {
      if (!dragHasFiles(types(e))) return;
      e.preventDefault(); // allows the drop
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: DragEvent) => {
      if (!dragHasFiles(types(e))) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!dragHasFiles(types(e))) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      const path = window.crew.getPathForFile(file);
      if (path) handler.current(path);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [enabled]);

  return enabled && over;
}
