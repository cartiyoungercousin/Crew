import { useEffect, useRef } from 'react';
import { rankMomentGate, rankMomentText, type RankMoment } from '@shared/home/ranks';
import { inQuietHours } from '@shared/workflowArming';
import { beansStore } from '../../../shared/beans/beansStore';
import { useFocusMode } from '../../../shared/useFocusMode';
import { useSettings } from '../../../shared/useSettings';
import { usePlayUi } from '../audio/AudioUiContext';
import { useMaybeOffice } from '../useOffice';
import { emitFeedback } from '../feedback/feedbackBus';
import { toastStore } from './toastStore';

export function RankMoments() {
  const office = useMaybeOffice();
  const playUi = usePlayUi();
  const focus = useFocusMode();
  const settings = useSettings();

  // The latest values, read when a moment arrives (the subscription itself is made once)
  const live = useRef({ focus, settings, office, playUi });
  useEffect(() => {
    live.current = { focus, settings, office, playUi };
  }, [focus, settings, office, playUi]);

  useEffect(() => {
    beansStore.start();
    const play = (moment: RankMoment, lifetime: number) => {
      const { focus: focusOn, settings: s, office: scene, playUi: chime } = live.current;
      const now = Date.now();
      const quietHours =
        (s['workflows.quietHours'] &&
          inQuietHours({ start: s['workflows.quietStart'], end: s['workflows.quietEnd'] }, now)) ||
        (s['desk.quietHours'] &&
          inQuietHours({ start: s['desk.quietStart'], end: s['desk.quietEnd'] }, now));
      const os = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const reducedMotion =
        s['ui.reducedMotion'] === 'on' || (s['ui.reducedMotion'] === 'system' && os);
      const gate = rankMomentGate({ focus: focusOn, quietHours, reducedMotion });

      if (gate.toast) {
        const text = rankMomentText(moment, lifetime);
        toastStore.notify({
          id: `rank:${moment.rank}`,
          title: text.title,
          description: text.description,
          reward: 0,
          icon: 'award',
          kicker: text.kicker,
          rank: moment.rank,
          rankUp: moment.kind === 'rankup',
        });
      }
      // the welcome note is a quiet hello (and can come as the window opens)
      if (gate.chime && moment.kind === 'rankup') chime('rankUp');
      if (gate.toast && moment.kind === 'rankup') emitFeedback('rankUp');
      // the welcome note is a quiet hello, not a celebration: only a real rank-up gets the cheer
      if (gate.reaction && moment.kind === 'rankup' && moment.agentId && scene) {
        scene.reactions.fire(moment.agentId, { kind: 'rankUp' });
      }
    };

    let waiting: { moment: RankMoment; lifetime: number } | null = null;
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !waiting) return;
      const { moment, lifetime } = waiting;
      waiting = null;
      play(moment, lifetime);
    };
    document.addEventListener('visibilitychange', onVisible);
    const off = beansStore.subscribeRankMoments((moment, lifetime) => {
      if (document.visibilityState === 'hidden') waiting = { moment, lifetime };
      else play(moment, lifetime);
    });
    return () => {
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return null;
}
