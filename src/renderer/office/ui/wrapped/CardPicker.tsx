import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import {
  WRAPPED_CARDS,
  cardAt,
  cardLine,
  cardShelves,
  hasCard,
  howToReach,
  nextCardLine,
} from '@shared/wrapped/cards';
import type { WrappedFeats } from '@shared/wrapped/types';
import { Icon } from '../../../shared/theme/Icon';
import { drawCardSwatch } from './cardRender';
import type { CardTheme } from './wrappedState';

const SWATCH = { width: 76, height: 44 };

interface Props {
  reached: number;
  feats: WrappedFeats;
  shown: number;
  automatic: boolean;
  fresh: readonly string[];
  theme: CardTheme;
  /** A card's id, or null for Automatic */
  onPick: (id: string | null) => void;
}

export function CardPicker({ reached, feats, shown, automatic, fresh, theme, onPick }: Props) {
  const [asked, setAsked] = useState<number | null>(null);
  const said =
    asked === null || asked === shown
      ? (nextCardLine(reached) ?? 'You have reached the last card.')
      : asked === -1
        ? `Automatic: your best card, now the ${cardAt(reached).name}`
        : hasCard(asked, reached, feats)
          ? cardLine(asked)
          : `${cardAt(asked).name}: ${howToReach(asked)}`;
  return (
    <div className="wrapped-cards">
      <p className="wrapped-cards-words" data-testid="wrapped-card-line">
        <span>{cardLine(shown)}</span>
        <span className="muted">{said}</span>
      </p>
      <div
        className="wrapped-shelves"
        role="radiogroup"
        aria-label="Card"
        onPointerLeave={() => setAsked(null)}
      >
        <label
          className="wrapped-auto"
          onPointerEnter={() => setAsked(-1)}
          data-testid="wrapped-swatch-automatic"
        >
          <input
            type="radio"
            name="wrapped-card"
            checked={automatic}
            aria-label="Automatic, your best card"
            onChange={() => onPick(null)}
            onFocus={() => setAsked(-1)}
            onBlur={() => setAsked(null)}
          />
          <span>
            Automatic <small>your best card</small>
          </span>
        </label>
        {cardShelves(reached, feats).map((shelf) => (
          <div
            key={shelf.group}
            className="wrapped-shelf"
            data-group={shelf.group}
            role="group"
            aria-label={shelf.label}
          >
            <span className="wrapped-shelf-name">{shelf.label}</span>
            <div className="wrapped-swatches">
              {shelf.cards.map((i) => {
                const c = WRAPPED_CARDS[i]!;
                const mine = hasCard(i, reached, feats);
                const isNew = fresh.includes(c.id);
                return (
                  <label
                    key={c.id}
                    data-locked={!mine || undefined}
                    data-new={isNew || undefined}
                    onPointerEnter={() => setAsked(i)}
                    data-testid={`wrapped-swatch-${c.id}`}
                  >
                    <input
                      type="radio"
                      name="wrapped-card"
                      checked={!automatic && i === shown}
                      aria-disabled={!mine || undefined}
                      aria-label={
                        mine
                          ? `${cardLine(i)}${isNew ? ', new' : ''}`
                          : `${c.name}, locked: ${howToReach(i)}`
                      }
                      onChange={() => {
                        if (mine) onPick(c.id);
                      }}
                      onFocus={() => setAsked(i)}
                      onBlur={() => setAsked(null)}
                    />
                    {mine ? (
                      <Swatch card={i} theme={theme} />
                    ) : (
                      <span className="wrapped-swatch wrapped-swatch-locked">
                        <Icon icon={Lock} size={11} />
                      </span>
                    )}
                  </label>
                );
              })}
              {shelf.more > 0 && (
                <span className="wrapped-more">
                  {shelf.group === 'beyond'
                    ? `and ${shelf.more} more beyond`
                    : `and ${shelf.more} more`}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Swatch({ card, theme }: { card: number; theme: CardTheme }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const timer = window.setTimeout(
      () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawCardSwatch(ctx, card, theme, canvas.width);
      },
      320 + card * 34,
    );
    return () => window.clearTimeout(timer);
  }, [canvas, card, theme]);
  return <canvas ref={setCanvas} className="wrapped-swatch" {...SWATCH} aria-hidden="true" />;
}
