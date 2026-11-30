import { useEffect, useState } from 'react';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { useSetting } from '../../shared/useSettings';
import { characterRegistry } from '../character/registry';
import { CharacterPicker } from './CharacterPicker';
import { Presence } from './Presence';

export function OnboardingAvatarRow() {
  const [avatar] = useSetting('owner.avatar');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [, bump] = useState(0);

  useEffect(() => {
    void characterRegistry.load().then(() => bump((n) => n + 1));
    return characterRegistry.subscribe(() => bump((n) => n + 1));
  }, []);

  const name = characterRegistry.get(ownerAvatarId(avatar))?.def.name ?? 'Picking one…';

  return (
    <>
      <div className="onb-pair-item" data-testid="onboarding-avatar">
        <span className="setting-label">You</span>
        <span>{name}</span>
        <button type="button" className="ghost compact" onClick={() => setPickerOpen(true)}>
          Change…
        </button>
      </div>
      <Presence show={pickerOpen} panel>
        {pickerOpen && <CharacterPicker mode="avatar" onClose={() => setPickerOpen(false)} />}
      </Presence>
    </>
  );
}
