import { useEffect, useRef } from 'react';
import { OverlayScene } from './scene/OverlayScene';

interface Props {
  quality: 'high' | 'low';
  /** Which display this overlay covers and which agents live on it */
  display: { index: number; count: number; spread: boolean };
  onScene: (scene: OverlayScene | null) => void;
  onFail: (reason: string) => void;
}

export function DeskStage({ quality, display, onScene, onFail }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  // Latest callbacks without re-creating the scene when the parent re-renders.
  const callbacks = useRef({ onScene, onFail });
  useEffect(() => {
    callbacks.current = { onScene, onFail };
  });

  const { index, count, spread } = display;
  useEffect(() => {
    const host = hostRef.current;
    const labels = labelsRef.current;
    if (!host || !labels) return;
    let scene: OverlayScene | null = null;
    try {
      scene = new OverlayScene(host, labels, {
        quality,
        display: { index, count, spread },
        onContextLost: () => callbacks.current.onFail('The graphics context was lost.'),
      });
      scene.start();
      callbacks.current.onScene(scene);
    } catch (error) {
      console.error('[crew] desk mode 3D could not start', error);
      callbacks.current.onFail(error instanceof Error ? error.message : String(error));
    }
    return () => {
      callbacks.current.onScene(null);
      scene?.dispose();
    };
  }, [quality, index, count, spread]);

  return (
    <div className="stage">
      <div className="strip-host" ref={hostRef} />
      <div className="dm-labels" ref={labelsRef} />
    </div>
  );
}
