// Pointer hover over characters: the pointer cursor, and a callback with the agent under it (or
// null)

export function installHover(
  canvas: HTMLElement,
  pick: (clientX: number, clientY: number) => string | null,
  onHover: (agentId: string | null) => void,
): () => void {
  let current: string | null = null;
  let queued: { x: number; y: number } | null = null;
  let frame = 0;

  const flush = (): void => {
    frame = 0;
    if (!queued) return;
    const id = pick(queued.x, queued.y);
    queued = null;
    if (id === current) return;
    current = id;
    canvas.style.cursor = id ? 'pointer' : '';
    onHover(id);
  };
  const move = (e: PointerEvent): void => {
    if (e.buttons !== 0) return; // dragging the camera
    queued = { x: e.clientX, y: e.clientY };
    if (!frame) frame = requestAnimationFrame(flush); // at most one pick per frame
  };
  const leave = (): void => {
    queued = null;
    if (current !== null) {
      current = null;
      canvas.style.cursor = '';
      onHover(null);
    }
  };
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerleave', leave);
  return () => {
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerleave', leave);
    if (frame) cancelAnimationFrame(frame);
    canvas.style.cursor = '';
  };
}
