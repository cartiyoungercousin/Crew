import { useEffect, useState } from 'react';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { characterRegistry } from '../character/registry';
import { CharacterPicker } from './CharacterPicker';
import { Presence } from './Presence';

export function OwnerAvatarSettings() {
  const [avatar] = useSetting('owner.avatar');
  const [shown, setShown] = useSetting('owner.showAvatar');
  const [carries, setCarries] = useSetting('owner.carriesHandoffs');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [, bump] = useState(0);

  useEffect(() => {
    void characterRegistry.load().then(() => bump((n) => n + 1));
    return characterRegistry.subscribe(() => bump((n) => n + 1));
  }, []);

  const id = ownerAvatarId(avatar);
  const name = characterRegistry.get(id)?.def.name ?? 'Not loaded yet';

  return (
    <section className="setting-block" data-testid="owner-avatar-section">
      <h3 className="setting-title">Your avatar</h3>
      <div
        className="setting-line"
        {...tip(
          'You lounge in the corner with a newspaper and react when you send, allow or deny something. Never an agent.',
          {
            side: 'left',
          },
        )}
      >
        <span>
          <span className="setting-label">Character</span> <strong>{name}</strong>
        </span>
        <button type="button" className="secondary compact" onClick={() => setPickerOpen(true)}>
          Change…
        </button>
      </div>
      <label className="switch-row">
        <span>
          <strong>Show my avatar in the office</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={shown}
          onChange={(e) => setShown(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip(
          'When you hand a result from one agent to another, your avatar carries the folder instead of the agent. Purely visual.',
          {
            side: 'left',
          },
        )}
      >
        <span>
          <strong>My avatar carries handoffs</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={carries}
          onChange={(e) => setCarries(e.target.checked)}
        />
      </label>
      <Presence show={pickerOpen} panel>
        {pickerOpen && <CharacterPicker mode="avatar" onClose={() => setPickerOpen(false)} />}
      </Presence>
    </section>
  );
}
