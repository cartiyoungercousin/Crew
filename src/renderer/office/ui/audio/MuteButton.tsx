import { Volume2, VolumeX } from 'lucide-react';
import { useHotkey } from '../../../shared/useHotkeys';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useSetting } from '../../../shared/useSettings';
import { usePlayUi } from './AudioUiContext';

interface Props {
  // `toolbar`: a ghost icon button in the HUD. `menu`: a full-width row in the More menu.
  variant?: 'toolbar' | 'menu';
  onDone?: () => void;
}

export function MuteButton({ variant = 'toolbar', onDone }: Props) {
  const [muted, setMuted] = useSetting('audio.muted');
  const playUi = usePlayUi();
  const mute = useHotkey('mute');
  const shortcut = mute.kbd;
  const label = muted ? 'Sound off' : 'Sound on';
  const toggle = () => {
    // Play the click only when sound is about to come back; muting should be silent
    if (muted) playUi('toggle');
    setMuted(!muted);
    onDone?.();
  };

  if (variant === 'menu') {
    return (
      <button
        type="button"
        role="menuitem"
        className="ghost mute-button"
        data-silent
        data-muted={muted}
        onClick={toggle}
      >
        {muted ? 'Sound off' : 'Sound on'}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="ghost icon-button hud-icon mute-button"
      data-silent
      data-muted={muted}
      aria-pressed={muted}
      aria-label={label}
      onClick={toggle}
      {...tip(muted ? 'Sound off' : 'Sound on', {
        side: 'bottom',
        kbd: shortcut,
      })}
    >
      <Icon icon={muted ? VolumeX : Volume2} />
    </button>
  );
}
