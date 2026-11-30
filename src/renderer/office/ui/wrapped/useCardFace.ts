// The top agent's face for the card

import { useEffect, useState } from 'react';
import { useAgents } from '../../../shared/useAgents';
import { useCharacterPortrait } from '../AgentSticker';

export function useCardFace(agentId: string | null) {
  const agents = useAgents();
  const [loaded, setLoaded] = useState<{ url: string; img: HTMLImageElement } | null>(null);
  const topAgent = agentId ? agents.find((a) => a.config.id === agentId) : undefined;
  const portraitUrl = useCharacterPortrait(topAgent?.config.characterId ?? null);
  useEffect(() => {
    if (!portraitUrl) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live) setLoaded({ url: portraitUrl, img });
    };
    img.src = portraitUrl;
    return () => {
      live = false;
    };
  }, [portraitUrl]);
  const image = loaded && loaded.url === portraitUrl ? loaded.img : null;
  return { topAgent, image };
}
