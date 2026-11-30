// The chat prompt (Crew House)

import { useSyncExternalStore } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import type { HouseController } from '../HouseController';

export function PromptToast({ controller }: { controller: HouseController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const prompt = state.prompt;
  if (!prompt) return null;
  return (
    <div
      className="pt"
      data-kind={prompt.kind}
      role="status"
      aria-live="polite"
      onClick={() => controller.acceptPrompt()}
    >
      <Icon icon={prompt.kind === 'needs' ? CircleAlert : CircleCheck} size={18} />
      <span className="pt-text">{prompt.text}</span>
      <span className="pt-key">
        <kbd>F</kbd> to chat
      </span>
    </div>
  );
}
