import { useState } from 'react';
import { Check, Lock } from 'lucide-react';
import type { Room } from '@shared/rooms';
import {
  LIGHT_MOODS,
  LIGHT_MOOD_LEVEL,
  MAX_ROOM_LEVEL,
  MOOD_NAMES,
  VIEW_NAMES,
  WINDOW_VIEWS,
  WINDOW_VIEW_LEVEL,
  moodAllowed,
  viewAllowed,
  type LightMood,
  type WindowView,
} from '@shared/roomStyle/levels';
import { STYLE_ERROR_TEXT, type RoomStyle } from '@shared/roomStyle/style';
import { COLLECTION_THEMES, ROOM_THEMES, activeTheme, type RoomTheme, levelName, themeUnlocked } from '@shared/roomStyle/themes';
import { useBeans } from '../../../shared/beans/beansStore';
import { formatBeans } from '../../../shared/beans/format';
import { Icon } from '../../../shared/theme/Icon';
import { purchaseFlow } from './roomStyleFlow';
import { levelPurchase, shortBy } from './roomStyleModel';
import { ThemeCard } from './ThemeCard';

function Meter({ level }: { level: number }) {
  return (
    <div
      className="rs-meter"
      role="img"
      aria-label={`Level ${level} of ${MAX_ROOM_LEVEL}`}
      style={{ ['--rs-ticks' as string]: MAX_ROOM_LEVEL }}
    >
      {Array.from({ length: MAX_ROOM_LEVEL }, (_, i) => (
        <span key={i} className="rs-tick" data-on={i < level} />
      ))}
    </div>
  );
}

const order = (t: RoomTheme): number => (t.reward ? 99 : t.level * 2 + (t.collection ? 1 : 0));

// The Level tab: the next level and its price, then the room's theme, window view and lighting.
export function LevelTab({ room, style }: { room: Room; style: RoomStyle }) {
  const beans = useBeans();
  const have = beans.ready ? beans.wallet.beans : 0;
  const next = levelPurchase(room.id, style.level);
  const short = next ? shortBy(have, next.price) : 0;
  const [note, setNote] = useState<string | null>(null);
  const shown = activeTheme(style).id;

  const choose = async (key: 'view' | 'mood' | 'theme', value: string) => {
    setNote(null);
    const r = await window.crew.roomStyle.setOption({ roomId: room.id, key, value });
    if (!r.ok) setNote(STYLE_ERROR_TEXT[r.code]);
  };

  return (
    <div className="rs-stack">
      <div>
        <p className="rs-eyebrow">Your office level, in every room</p>
        <Meter level={style.level} />
      </div>

      {next ? (
        <section className="rs-card rs-card-compact" aria-label="Next level">
          <div className="rs-card-row">
            <div>
              <p className="rs-eyebrow">Next: Level {next.toLevel}</p>
              <h3 className="rs-card-title">{levelName(next.toLevel)}</h3>
            </div>
            <button
              type="button"
              className="rs-buy"
              disabled={short > 0}
              onClick={() => purchaseFlow.ask(next)}
            >
              Level up · {formatBeans(next.price)}
            </button>
          </div>
          {short > 0 && <p className="rs-short">{formatBeans(short)} more Beans to go.</p>}
        </section>
      ) : (
        // the same card as the next level's, so nothing below it moves; it says plainly that there
        // is no level above
        <section className="rs-card rs-card-compact" aria-label="Top level">
          <div className="rs-card-row">
            <div>
              <p className="rs-eyebrow">Level {MAX_ROOM_LEVEL}</p>
              <h3 className="rs-card-title">{levelName(MAX_ROOM_LEVEL)}</h3>
            </div>
            <span className="rs-top">
              <Icon icon={Check} /> Top level
            </span>
          </div>
        </section>
      )}

      <section className="rs-group" aria-label="Theme">
        <h3 className="rs-group-title">Theme</h3>
        <div className="rs-themes" role="radiogroup" aria-label="Theme">
          {[...ROOM_THEMES, ...COLLECTION_THEMES]
            .sort((x, y) => order(x) - order(y))
            .map((t) => (
              <ThemeCard
                key={t.id}
                theme={t}
                shown={shown === t.id}
                locked={!themeUnlocked(style.level, t.id)}
                onPick={() => void choose('theme', t.id)}
              />
            ))}
        </div>
        {style.level < MAX_ROOM_LEVEL && (
          <p className="rs-hint">
            <Icon icon={Lock} /> Next theme at Level {style.level + 1}.
          </p>
        )}
      </section>

      <section className="rs-group" aria-label="Window view">
        <h3 className="rs-group-title">Window view</h3>
        <div className="rs-seg" role="radiogroup" aria-label="Window view">
          {WINDOW_VIEWS.map((v: WindowView) => {
            const allowed = viewAllowed(style.level, v);
            return (
              <button
                key={v}
                type="button"
                role="radio"
                className="ghost rs-seg-btn"
                data-label={VIEW_NAMES[v]}
                aria-checked={style.view === v}
                disabled={!allowed}
                onClick={() => void choose('view', v)}
              >
                {VIEW_NAMES[v]}
              </button>
            );
          })}
        </div>
        {style.level < WINDOW_VIEW_LEVEL && (
          <p className="rs-hint">
            <Icon icon={Lock} /> Opens at Level {WINDOW_VIEW_LEVEL}.
          </p>
        )}
      </section>

      <section className="rs-group" aria-label="Lighting">
        <h3 className="rs-group-title">Lighting</h3>
        <div className="rs-seg" role="radiogroup" aria-label="Lighting">
          {LIGHT_MOODS.map((m: LightMood) => (
            <button
              key={m}
              type="button"
              role="radio"
              className="ghost rs-seg-btn"
              data-label={MOOD_NAMES[m]}
              aria-checked={style.mood === m}
              disabled={!moodAllowed(style.level, m)}
              onClick={() => void choose('mood', m)}
            >
              {MOOD_NAMES[m]}
            </button>
          ))}
        </div>
        {style.level < LIGHT_MOOD_LEVEL && (
          <p className="rs-hint">
            <Icon icon={Lock} /> Opens at Level {LIGHT_MOOD_LEVEL}.
          </p>
        )}
      </section>
      {note && (
        <p className="rs-note" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
