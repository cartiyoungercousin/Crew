import { useEffect, useMemo, useState } from 'react';
import { Share2 } from 'lucide-react';
import { wrappedRank } from '@shared/home/ranks';
import { cardModel } from '@shared/wrapped/card';
import { PERIOD_LABEL } from '@shared/wrapped/types';
import { Icon } from '../../../shared/theme/Icon';
import { useRank } from '../../../shared/beans/useRank';
import { reachedCard, shownCard } from '@shared/wrapped/cards';
import { finishOf } from './cardLooks';
import { drawCard, previewK } from './cardRender';
import { loadPrefs, openWrapped } from './wrappedState';
import { useCardFace } from './useCardFace';
import { useCardFonts } from './useCardFonts';
import { useCardMaterial } from './useCardMaterial';
import { useCardMug } from './useCardMug';
import { useWrappedBundle } from './useWrappedBundle';

/** The preview is the X-size card (16:9) drawn small: 2x its 440 px so it is sharp on a dense screen */
const PREVIEW_PX = 880;
const PREVIEW_K = previewK(PREVIEW_PX, 'x');

export function WrappedPreview() {
  const [prefs] = useState(loadPrefs);
  const { bundle } = useWrappedBundle(null, 0);
  const fontsReady = useCardFonts();
  const rankIndex = useRank()?.index ?? null;
  const card = shownCard(
    reachedCard(rankIndex, bundle?.allTokens ?? 0),
    prefs.card,
    bundle?.feats ?? null,
  );
  const theme = finishOf(card, prefs.theme);
  const mug = useCardMug(theme);
  const metal = useCardMaterial(
    bundle ? { card, theme, format: 'x', side: 'front', k: PREVIEW_K } : null,
  );
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);

  const model = useMemo(() => {
    const stats = bundle ? bundle[prefs.period] : null;
    return stats && bundle
      ? cardModel(stats, {
          now: bundle.generatedAt,
          hideNames: prefs.hideNames,
          rank: rankIndex === null ? null : wrappedRank(rankIndex),
          card,
        })
      : null;
  }, [bundle, prefs.period, prefs.hideNames, rankIndex, card]);

  const { topAgent, image } = useCardFace(model?.topAgent?.agentId ?? null);
  const color = topAgent?.config.color ?? null;
  const initial = model?.topAgent?.initial ?? '?';

  useEffect(() => {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !model || !fontsReady) return;
    drawCard(ctx, {
      model,
      theme,
      format: 'x',
      rough: true,
      face: { image, color, initial },
      mug,
      previewWidth: PREVIEW_PX,
    });
  }, [canvas, model, fontsReady, theme, image, color, initial, mug, metal]);

  const label = PERIOD_LABEL[prefs.period];
  return (
    <section className="wp-wrapped" aria-label="Crew Wrapped preview" data-testid="wallet-wrapped">
      {model ? (
        <button
          type="button"
          className="wp-wrapped-card"
          onClick={openWrapped}
          aria-label={`${model.summary} Open Crew Wrapped`}
        >
          <canvas
            ref={setCanvas}
            width={PREVIEW_PX}
            height={Math.round((PREVIEW_PX * 9) / 16)}
            aria-hidden="true"
            data-testid="wallet-wrapped-canvas"
          />
        </button>
      ) : (
        <p className="wp-wrapped-empty muted">
          {bundle
            ? `Finish a turn and ${label.toLowerCase()} shows up here.`
            : 'Reading your history…'}
        </p>
      )}
      <div className="wp-wrapped-row">
        <span className="wp-wrapped-title">Crew Wrapped · {label}</span>
        <button type="button" className="ghost compact" onClick={openWrapped}>
          Open Wrapped
        </button>
        <button
          type="button"
          className="secondary compact"
          onClick={openWrapped}
          data-testid="wallet-wrapped-share"
        >
          <Icon icon={Share2} />
          Share…
        </button>
      </div>
    </section>
  );
}
