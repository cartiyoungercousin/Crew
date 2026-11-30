import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, Share2, Smartphone } from 'lucide-react';
import { wrappedRank } from '@shared/home/ranks';
import { cardModel } from '@shared/wrapped/card';
import { cardAt, reachedCard, shownCard } from '@shared/wrapped/cards';
import {
  SHARE_FORMAT_IDS,
  SHARE_FORMATS,
  shareFileName,
  type ShareFormatId,
} from '@shared/wrapped/formats';
import { SHARE_HINT, shareText, type ShareTarget } from '@shared/wrapped/share';
import { PERIOD_LABEL, WRAPPED_PERIODS, type WrappedPeriod } from '@shared/wrapped/types';
import { Icon } from '../../../shared/theme/Icon';
import { useRank } from '../../../shared/beans/useRank';
import { useRooms } from '../../../shared/roomStores';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { useCoverShown } from '../dashboard/monitorView';
import { useOffice } from '../useOffice';
import { MenuButton, type MenuItem } from '../dashboard/modules/MenuButton';
import {
  CARD_SIZES,
  drawCard,
  drawCardBack,
  type CardDrawInput,
  type CardFace,
} from './cardRender';
import { canvasToPng } from './cardExport';
import { inputsAfterFace } from './cardInputs';
import { copyCardPng, saveCardPng, shareCardNatively, shareCardToSite } from './wrappedActions';
import { loadPrefs, savePrefs, type CardTheme, type WrappedPrefs } from './wrappedState';
import { useCardFace } from './useCardFace';
import { useCardFonts } from './useCardFonts';
import { useNewCards } from './useNewCards';
import { useCardMaterial } from './useCardMaterial';
import { CardPicker } from './CardPicker';
import { finishOf, hasTwoFinishes, lookOf } from './cardLooks';
import { loadCardMug, useCardMug } from './useCardMug';
import { MetalCard, type CardSide } from './MetalCard';
import type { CardLight } from './cardMetal';
import { useWrappedBundle } from './useWrappedBundle';

const THEMES: readonly { id: CardTheme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
];
const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

type Action = 'save' | 'copy' | 'x' | 'linkedin' | 'native' | 'instagram';

interface Props {
  onClose: () => void;
  /** Bumped on every open: the numbers are read again */
  openCount: number;
}

let marked = false;

// Draw the card into its canvas
function paintCard(canvas: HTMLCanvasElement, side: CardSide, input: CardDrawInput): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const began = performance.now();
  (side === 'back' ? drawCardBack : drawCard)(ctx, input);
  canvas.dataset['drawMs'] = String(Math.round((performance.now() - began) * 10) / 10);
  canvas.dataset['drawn'] = 'true';
  canvas.dataset['face'] = input.face.image ? 'portrait' : 'initial';
  if (!marked) {
    marked = true;
    performance.mark('crew:wrapped-drawn');
  }
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const frames = (n: number): Promise<void> =>
  new Promise((resolve) => {
    const next = (left: number): void => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => next(left - 1));
    };
    next(n);
  });

type Say = { tone: 'ok' | 'warn'; text: string } | null;

// A small radio group in the app's segmented look.
function Choice<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string;
  label: string;
  value: T;
  options: readonly { id: T; label: string; hint?: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.id} title={o.hint}>
          <input
            type="radio"
            name={name}
            checked={value === o.id}
            onChange={() => onChange(o.id)}
            aria-label={o.label}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

export function WrappedModal({ onClose, openCount }: Props) {
  const [chosen, setPrefs] = useState<WrappedPrefs>(loadPrefs);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [say, setSay] = useState<Say>(null);
  const rooms = useRooms();
  const { bundle, loading, failed } = useWrappedBundle(roomId, openCount);
  const fontsReady = useCardFonts();
  const office = useOffice();
  const dashboardShown = useCoverShown();

  const update = useCallback((patch: Partial<WrappedPrefs>) => {
    setSay(null);
    setPrefs((old) => {
      const next = { ...old, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const roomName = roomId ? (rooms.find((r) => r.id === roomId)?.name ?? null) : null;
  const rankIndex = useRank()?.index ?? null;
  // which card: the furthest one reached by rank or tokens, or any other the user has and picked
  const reached = reachedCard(rankIndex, bundle?.allTokens ?? 0);
  const card = shownCard(reached, chosen.card, bundle?.feats ?? null);
  // a card with one finish is drawn in it, whatever the switch was last set to
  const prefs: WrappedPrefs = { ...chosen, theme: finishOf(card, chosen.theme) };
  const mug = useCardMug(prefs.theme);
  const stats = bundle ? bundle[prefs.period] : null;
  const metal = useCardMaterial(
    bundle ? { card, theme: prefs.theme, format: prefs.format, side: 'both' } : null,
  );
  const model = useMemo(
    () =>
      stats && bundle
        ? cardModel(stats, {
            now: bundle.generatedAt,
            roomName,
            hideNames: prefs.hideNames,
            rank: rankIndex === null ? null : wrappedRank(rankIndex),
            card,
          })
        : null,
    [stats, bundle, roomName, rankIndex, prefs.hideNames, card],
  );

  // a card unlocked since the window was last open is marked as new, this once
  const fresh = useNewCards(
    bundle ? { reached, feats: bundle.feats, sure: rankIndex !== null } : null,
    chosen.seenCards,
    (seenCards) => update({ seenCards }),
  );

  // the top agent's face: the portrait the rest of the app already shows, or its initial on its
  // colour
  const top = model?.topAgent ?? null;
  const { topAgent, image } = useCardFace(top?.agentId ?? null);

  // an ambient touch, once per opening
  const cheered = useRef(false);
  const topId = top?.agentId ?? null;
  useEffect(() => {
    if (cheered.current || !topId || dashboardShown) return;
    cheered.current = true;
    office.reactions.fire(topId, { kind: 'wrappedOpened' });
  }, [topId, dashboardShown, office]);

  const face: CardFace = useMemo(
    () => ({
      image,
      color: topAgent?.config.color ?? null,
      initial: top?.initial ?? '?',
    }),
    [image, topAgent?.config.color, top?.initial],
  );

  // The face can still be on its way (a character is drawn the first time it is asked for)
  const faceIsReady = !topAgent?.config.characterId || image !== null;
  const faceReady = useRef(true);
  useEffect(() => {
    faceReady.current = faceIsReady;
  }, [faceIsReady]);
  const live = useRef({ model, theme: prefs.theme, face });
  useEffect(() => {
    live.current = { model, theme: prefs.theme, face };
  });

  // draw a side of the card (after the window has painted
  const paint = useCallback(
    (canvas: HTMLCanvasElement, side: CardSide, light: CardLight) => {
      if (!model || !fontsReady) return;
      paintCard(canvas, side, {
        model,
        theme: prefs.theme,
        format: prefs.format,
        face,
        mug,
        light,
        rough: true,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `metal` changes when the fine metal is ready: draw again
    [model, fontsReady, prefs.theme, prefs.format, face, mug, metal],
  );

  const pngFor = async (
    format: ShareFormatId,
    from: { model: typeof model; theme: CardTheme; face: CardFace },
  ): Promise<Uint8Array> => {
    const { model, theme, face } = from;
    if (!model) throw new Error('No card.');
    const { width, height } = CARD_SIZES[format];
    const other = document.createElement('canvas');
    other.width = width;
    other.height = height;
    const ctx = other.getContext('2d');
    if (!ctx) throw new Error('No canvas.');
    const picture = await loadCardMug(theme);
    drawCard(ctx, { model, theme, format, face, mug: picture });
    return canvasToPng(other);
  };

  const fileFor = (format: ShareFormatId): string =>
    shareFileName(PERIOD_LABEL[prefs.period], bundle?.generatedAt ?? 0, format);

  const act = async (kind: Action) => {
    if (!model || busy) return;
    setBusy(kind);
    setSay(null);
    try {
      // wait for the portrait and the redraw that follows, then draw from what the window holds now
      const from = await inputsAfterFace(
        () => faceReady.current,
        () => live.current,
        { pause: () => pause(100), redraw: () => frames(2) },
      );
      const savedAs = (path: string): string => path.split(/[\\/]/).pop() ?? 'the picture';
      if (kind === 'save' || kind === 'instagram') {
        // "Save for Instagram" is always the story size, whatever the preview shows
        const format = kind === 'instagram' ? 'story' : prefs.format;
        const result = await saveCardPng(await pngFor(format, from), fileFor(format));
        if (result.ok)
          setSay({
            tone: 'ok',
            text:
              kind === 'instagram'
                ? `Saved as ${savedAs(result.path)}. Send it to your phone, then add it to your story.`
                : `Saved as ${savedAs(result.path)}.`,
          });
        else if (result.code !== 'cancelled')
          setSay({ tone: 'warn', text: 'The picture could not be saved. Try another folder.' });
      } else if (kind === 'copy') {
        const result = await copyCardPng(await pngFor(prefs.format, from));
        setSay(
          result.ok
            ? { tone: 'ok', text: 'Copied. Paste it into your post.' }
            : { tone: 'warn', text: 'The picture could not be copied. Save it instead.' },
        );
      } else if (kind === 'native') {
        const result = await shareCardNatively(
          await pngFor(prefs.format, from),
          fileFor(prefs.format),
        );
        if (!result.ok)
          setSay({
            tone: 'warn',
            text: 'The share menu could not open. Save the picture instead.',
          });
      } else {
        const target: ShareTarget = kind;
        const result = await shareCardToSite(
          await pngFor(prefs.format, from),
          target,
          shareText(model),
        );
        setSay(
          result.ok
            ? { tone: 'ok', text: SHARE_HINT }
            : result.code === 'open_failed'
              ? {
                  tone: 'warn',
                  text: 'Image copied, but your browser did not open. Paste it into your post.',
                }
              : { tone: 'warn', text: 'The picture could not be shared. Save it instead.' },
        );
      }
    } catch {
      setSay({ tone: 'warn', text: 'The picture could not be made. Try again.' });
    } finally {
      setBusy(null);
    }
  };

  const off = !model || busy !== null;
  const shareItems: readonly MenuItem[] = [
    {
      id: 'x',
      label: 'Post to X',
      icon: ExternalLink,
      hint: 'Copies image, opens X',
      disabled: off,
      onSelect: () => void act('x'),
    },
    {
      id: 'linkedin',
      label: 'Post to LinkedIn',
      icon: ExternalLink,
      hint: 'Copies image, opens the feed',
      disabled: off,
      onSelect: () => void act('linkedin'),
    },
    IS_MAC
      ? {
          id: 'native',
          label: 'Share…',
          icon: Share2,
          hint: 'AirDrop, Messages, Mail',
          separatorBefore: true,
          disabled: off,
          onSelect: () => void act('native'),
        }
      : {
          id: 'instagram',
          label: 'Save for Instagram',
          icon: Smartphone,
          hint: 'Story size, to send to your phone',
          separatorBefore: true,
          disabled: off,
          onSelect: () => void act('instagram'),
        },
  ];

  // another period that has something to show, for the empty state
  const elsewhere: WrappedPeriod | null =
    bundle && !model
      ? (WRAPPED_PERIODS.find((p) => p !== prefs.period && bundle[p].turns > 0) ?? null)
      : null;

  const size = CARD_SIZES[prefs.format];
  const note = stats?.partial
    ? 'Crew keeps the last 400 turns (up to 30 days), so earlier work is not counted.'
    : null;

  return (
    <Modal
      title="Crew Wrapped"
      subtitle="Save or copy a picture of your work. Nothing is uploaded."
      onClose={onClose}
      wide
      className="wrapped-modal"
      footer={
        <>
          <div className="wrapped-looks">
            {hasTwoFinishes(card) ? (
              <Choice
                name="wrapped-theme"
                label="Card look"
                value={prefs.theme}
                options={THEMES}
                onChange={(theme) => update({ theme })}
              />
            ) : (
              <span className="wrapped-one-finish" data-testid="wrapped-one-finish">
                One finish
              </span>
            )}
            <label className="wrapped-hide" title="Leaves the project's name off the card">
              <input
                type="checkbox"
                checked={prefs.hideNames}
                onChange={(e) => update({ hideNames: e.target.checked })}
                data-testid="wrapped-hide-names"
              />
              <span>Hide project names</span>
            </label>
          </div>
          <MenuButton
            label="Share"
            menuLabel="Share the card"
            className="secondary wrapped-share"
            align="start"
            items={shareItems}
            testId="wrapped-share"
          >
            <Icon icon={Share2} />
            Share
          </MenuButton>
          <button
            type="button"
            className="secondary"
            disabled={!model || busy !== null}
            onClick={() => void act('copy')}
            data-testid="wrapped-copy"
          >
            <Icon icon={Copy} />
            Copy image
          </button>
          <button
            type="button"
            disabled={!model || busy !== null}
            onClick={() => void act('save')}
            data-testid="wrapped-save"
          >
            <Icon icon={Download} />
            Save image…
          </button>
        </>
      }
    >
      <div className="wrapped-controls">
        <Choice
          name="wrapped-period"
          label="Period"
          value={prefs.period}
          options={WRAPPED_PERIODS.map((id) => ({ id, label: PERIOD_LABEL[id] }))}
          onChange={(period) => update({ period })}
        />
        <Select
          aria-label="Card size"
          value={prefs.format}
          onChange={(e) => update({ format: e.target.value as ShareFormatId })}
          data-testid="wrapped-format"
        >
          {SHARE_FORMAT_IDS.map((id) => (
            <option key={id} value={id}>
              {SHARE_FORMATS[id].label} ({SHARE_FORMATS[id].width} x {SHARE_FORMATS[id].height})
            </option>
          ))}
        </Select>
        {rooms.length > 1 && (
          <Select
            aria-label="Project"
            value={roomId ?? ''}
            onChange={(e) => {
              setSay(null);
              setRoomId(e.target.value === '' ? null : e.target.value);
            }}
          >
            <option value="">All projects</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      <div className="wrapped-stage" data-format={prefs.format}>
        {model ? (
          // a new card for each choice, so it arrives again
          <MetalCard
            key={`${card}:${prefs.period}:${roomId ?? ''}:${prefs.theme}:${prefs.format}`}
            width={size.width}
            height={size.height}
            designWidth={SHARE_FORMATS[prefs.format].designWidth}
            edge={lookOf(card, prefs.theme).edge}
            label={model.summary}
            backLabel={[
              `The back of the card. ${model.rangeLabel}`,
              ...model.facts.map((f) => `${f.label} ${f.value}`),
            ].join('. ')}
            paint={paint}
          />
        ) : (
          <div className="wrapped-empty" data-testid="wrapped-empty">
            {loading ? (
              <p className="muted">Reading your history…</p>
            ) : failed ? (
              <p className="muted">Crew could not read your history just now.</p>
            ) : (
              <>
                <p className="wrapped-empty-title">
                  Nothing to show for {PERIOD_LABEL[prefs.period].toLowerCase()} yet.
                </p>
                <p className="muted">Finish a turn with an agent and it counts here.</p>
                {elsewhere && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => update({ period: elsewhere })}
                  >
                    Show {PERIOD_LABEL[elsewhere].toLowerCase()}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {!bundle ? (
        <div className="wrapped-cards" />
      ) : (
        <CardPicker
          reached={reached}
          feats={bundle.feats}
          shown={card}
          automatic={chosen.card === null || cardAt(card).id !== chosen.card}
          fresh={fresh}
          theme={chosen.theme}
          onPick={(id) => update({ card: id })}
        />
      )}

      <p className="wrapped-note" role="status" data-tone={say?.tone} data-testid="wrapped-status">
        {say?.text ??
          note ??
          (model ? 'Drag the card to turn it. Saved pictures always show the front.' : '')}
      </p>
    </Modal>
  );
}
