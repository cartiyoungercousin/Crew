// the palette entries only the illustrated interface has

import { useMemo } from 'react';
import { useCurrentRoomId } from '../../../shared/roomStores';
import { setFocusMode, useFocusMode } from '../../../shared/useFocusMode';
import { useAppState } from '../../../shared/useAppState';
import { useSetting } from '../../../shared/useSettings';
import { musicControl, trackLine, useMusicView } from '../../audio/musicControl';
import { useOffice } from '../useOffice';
import { useMonitorView } from '../dashboard/monitorView';
import { openScreen } from '../screens/screenState';
import { openWrapped } from '../wrapped/wrappedState';
import type { PaletteCommand } from './commands';

export function useCrewPaletteExtras(): PaletteCommand[] {
  const office = useOffice();
  const focusMode = useFocusMode();
  const roomId = useCurrentRoomId();
  const state = useAppState();
  const [view] = useMonitorView();
  const overlayOn = state?.deskModeVisible ?? false;
  const music = useMusicView();
  const [musicSource] = useSetting('music.source');

  return useMemo(() => {
    const out: PaletteCommand[] = [
      {
        id: 'crew:focus',
        group: 'Actions',
        label: focusMode ? 'Turn focus mode off' : 'Focus mode',
        hint: 'Dim everyone who is fine',
        keywords: 'dim calm attention',
        run: () => setFocusMode(!focusMode),
      },
      {
        id: 'crew:overlay',
        group: 'Actions',
        label: overlayOn ? 'Hide desk buddies' : 'Show desk buddies',
        hint: 'The little characters on your desktop',
        keywords: 'overlay pets desktop',
        run: () => void window.crew.toggleDeskMode(),
      },
      {
        id: 'crew:wallet',
        group: 'Panels',
        label: 'Wallet',
        hint: 'Beans, receipts and achievements',
        keywords: 'beans coins rank achievements',
        run: () => openScreen('wallet'),
      },
      {
        id: 'crew:wrapped',
        group: 'Actions',
        label: 'Crew Wrapped',
        hint: 'A picture of your work to save, post or share',
        keywords: 'wrapped share card stats instagram story twitter x linkedin post image',
        run: openWrapped,
      },
    ];
    if (music.ready) {
      const playing = music.now.playing && music.blocked === null;
      const track = trackLine(music.now);
      const canSkip = music.blocked === null && musicSource !== 'off' && music.now.key !== null;
      out.push({
        id: 'music:toggle',
        group: 'Actions',
        label: playing ? 'Pause music' : musicSource === 'off' ? 'Play the Crew mix' : 'Play music',
        ...(track ? { hint: track } : {}),
        keywords: 'music play pause resume stop song audio',
        run: () => musicControl.toggle(),
      });
      if (canSkip && music.now.canNext) {
        out.push({
          id: 'music:next',
          group: 'Actions',
          label: 'Next track',
          hint: 'Skip this song',
          keywords: 'music skip next song track forward',
          run: () => musicControl.next(),
        });
      }
      if (canSkip) {
        out.push({
          id: 'music:previous',
          group: 'Actions',
          label: 'Previous track',
          hint: 'Back to the song before',
          keywords: 'music previous back song track restart',
          run: () => musicControl.previous(),
        });
      }
      for (const source of ['mix', 'mine', 'off'] as const) {
        if (source === musicSource) continue;
        out.push({
          id: `music:source:${source}`,
          group: 'Actions',
          label:
            source === 'mix'
              ? 'Music: Crew mix'
              : source === 'mine'
                ? 'Music: My music'
                : 'Turn background music off',
          keywords: 'music source mix mine folder songs off silence',
          run: () => musicControl.setSource(source),
        });
      }
    }
    if (roomId !== null) {
      out.push({
        id: 'crew:roomStyle',
        group: 'Panels',
        label: 'Customize room',
        hint: 'Level it up and dress it',
        keywords: 'decorate theme furniture upgrade',
        run: () => openScreen('roomStyle'),
      });
    }
    if (view === 'office') {
      out.push({
        id: 'crew:reset',
        group: 'Actions',
        label: 'Reset view',
        hint: 'Put the camera back',
        keywords: 'camera zoom',
        run: () => office.scene.resetView(),
      });
    }
    return out;
  }, [
    office,
    focusMode,
    overlayOn,
    roomId,
    view,
    music.ready,
    music.now,
    music.blocked,
    musicSource,
  ]);
}
