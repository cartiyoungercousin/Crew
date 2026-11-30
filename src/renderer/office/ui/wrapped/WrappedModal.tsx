import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { wrappedRank } from '@shared/home/ranks';
import { cardModel } from '@shared/wrapped/card';
import { cardFileName } from '@shared/wrapped/format';
import { PERIOD_LABEL, WRAPPED_PERIODS, type WrappedPeriod } from '@shared/wrapped/types';
import { Icon } from '../../../shared/theme/Icon';
import { useRank } from '../../../shared/beans/useRank';
import { useRooms } from '../../../shared/roomStores';
import { useAgents } from '../../../shared/useAgents';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { useCharacterPortrait } from '../AgentSticker';
import { useCoverShown } from '../dashboard/monitorView';
import { useOffice } from '../useOffice';
import { CARD_SIZES, drawCard, type CardDrawInput, type CardFace } from './cardRender';
import { canvasToPng } from './cardExport';
import { copyCardPng, saveCardPng } from './wrappedActions';
import {
  loadPrefs,
  savePrefs,
  type CardFormat,
  type CardTheme,
  type WrappedPrefs,
} from './wrappedState';
import { useCardFonts } from './useCardFonts';
import { useWrappedBundle } from './useWrappedBundle';

const THEMES: readonly { id: CardTheme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
];
const FORMATS: readonly { id: CardFormat; label: string; hint: string }[] = [
  { id: 'landscape', label: 'Wide', hint: '1200 x 630, for a post' },
  { id: 'portrait', label: 'Tall', hint: '1080 x 1350, for a story' },
];

interface Props {
  onClose: () => void;
  openCount: number;
}

let marked = false;

function paintCard(canvas: HTMLCanvasElement, input: CardDrawInput): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const began = performance.now();
  drawCard(ctx, input);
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
  const [prefs, setPrefs] = useState<WrappedPrefs>(loadPrefs);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'copy' | null>(null);
  const [say, setSay] = useState<Say>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const [loaded, setLoaded] = useState<{ url: string; img: HTMLImageElement } | null>(null);
  const rooms = useRooms();
  const agents = useAgents();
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
  const stats = bundle ? bundle[prefs.period] : null;
  const rankIndex = useRank()?.index ?? null;
  const model = useMemo(
    () =>
      stats && bundle
        ? cardModel(stats, {
            now: bundle.generatedAt,
            roomName,
            rank: rankIndex === null ? null : wrappedRank(rankIndex),
          })
        : null,
    [stats, bundle, roomName, rankIndex],
  );

  // the top agent's face: the portrait the rest of the app already shows, or its initial on its
  // colour
  const top = model?.topAgent ?? null;
  const topAgent = top ? agents.find((a) => a.config.id === top.agentId) : undefined;
  const portraitUrl = useCharacterPortrait(topAgent?.config.characterId ?? null);
  useEffect(() => {
    if (!portraitUrl) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live) setLoaded({ url: portraitUrl, img });
    };
    img.src = portraitUrl;
    return () => {
      live = false;
    };
  }, [portraitUrl]);
  const image = loaded && loaded.url === portraitUrl ? loaded.img : null;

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

  // draw the card (after the window has painted: this never delays opening)
  useEffect(() => {
    if (!canvasEl || !model || !fontsReady) return;
    paintCard(canvasEl, { model, theme: prefs.theme, format: prefs.format, face });
  }, [canvasEl, model, fontsReady, prefs.theme, prefs.format, face]);

  const act = async (kind: 'save' | 'copy') => {
    if (!canvasEl || !model || busy) return;
    setBusy(kind);
    setSay(null);
    try {
      for (let i = 0; i < 30 && !faceReady.current; i++) await pause(100);
      await frames(2);
      const png = await canvasToPng(canvasEl);
      if (kind === 'save') {
        const result = await saveCardPng(
          png,
          cardFileName(
            PERIOD_LABEL[prefs.period],
            bundle?.generatedAt ?? 0,
            prefs.format === 'portrait',
          ),
        );
        if (result.ok)
          setSay({
            tone: 'ok',
            text: `Saved as ${result.path.split(/[\\/]/).pop() ?? 'the picture'}.`,
          });
        else if (result.code !== 'cancelled')
          setSay({ tone: 'warn', text: 'The picture could not be saved. Try another folder.' });
      } else {
        const result = await copyCardPng(png);
        setSay(
          result.ok
            ? { tone: 'ok', text: 'Copied. Paste it into your post.' }
            : { tone: 'warn', text: 'The picture could not be copied. Save it instead.' },
        );
      }
    } catch {
      setSay({ tone: 'warn', text: 'The picture could not be made. Try again.' });
    } finally {
      setBusy(null);
    }
  };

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
            <Choice
              name="wrapped-theme"
              label="Card look"
              value={prefs.theme}
              options={THEMES}
              onChange={(theme) => update({ theme })}
            />
            <Choice
              name="wrapped-format"
              label="Card shape"
              value={prefs.format}
              options={FORMATS}
              onChange={(format) => update({ format })}
            />
          </div>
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
          // a new canvas for each choice, so the card fades in again (the draw runs in an effect
          // below)
          <canvas
            className="wrapped-card"
            key={`${prefs.period}:${roomId ?? ''}:${prefs.theme}:${prefs.format}`}
            ref={setCanvasEl}
            width={size.width}
            height={size.height}
            role="img"
            aria-label={model.summary}
            data-testid="wrapped-canvas"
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

      <p className="wrapped-note" role="status" data-tone={say?.tone} data-testid="wrapped-status">
        {say?.text ?? note ?? ''}
      </p>
    </Modal>
  );
}
