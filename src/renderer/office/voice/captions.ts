type CaptionListener = (agentId: string, caption: string | null) => void;

const listeners = new Set<CaptionListener>();

export function setCaption(agentId: string, caption: string | null): void {
  for (const listener of listeners) listener(agentId, caption);
}

export function subscribeCaptions(listener: CaptionListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
