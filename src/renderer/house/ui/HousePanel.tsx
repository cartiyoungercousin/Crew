import { useEffect, useState, useSyncExternalStore } from 'react';
import { ArrowUpRight, Bean, DoorOpen, Hammer, X } from 'lucide-react';
import { TIER_IDS, tierRank, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { floorTemplateOf } from '@shared/home/floorTemplates';
import { newestHouse, type HomeView } from '@shared/home/ipc';
import { Icon } from '../../shared/theme/Icon';
import { assetUrl } from '../../shared/assets/AssetLoader';
import { useBeans } from '../../shared/beans/beansStore';
import { formatBeans } from '../../shared/beans/format';
import { usePlayUi } from '../../office/ui/audio/AudioUiContext';
import type { HouseController } from '../HouseController';
import { catalogLookup } from '../data/houseCatalog';
import { TIER_NAMES } from '../build/shop';
import { previewUpgrade, type UpgradePreview } from '../build/upgradePlan';
import { comfortMeter } from '../build/comfortView';
import { ComfortBlock } from './ComfortMeter';
import { ConfirmDialog } from './ConfirmDialog';

type Pending =
  | { kind: 'upgrade'; tier: TierId }
  | { kind: 'slot'; id: string; level: number; name: string; price: number; blurb: string }
  | null;

function TierPicture({ tier, label }: { tier: TierId; label: string }) {
  return (
    <div className="hp-pic" data-tier={tier}>
      <img src={assetUrl(`ui/tiers/${tier}.webp`)} alt={label} draggable={false} />
    </div>
  );
}

function Slots({
  view,
  focusId,
  onBuy,
}: {
  view: HomeView;
  focusId: string | null;
  onBuy(p: Extract<Pending, { kind: 'slot' }>): void;
}) {
  if (view.expansions.length === 0) return null;
  const slots = view.blueprint.expansionSlots;
  return (
    <section className="hp-section" aria-label="Rooms and floors">
      <h3>{slots.some((s) => s.floorTemplate) ? 'Floors to fit out' : 'Add a room'}</h3>
      <ul className="hp-slots">
        {view.expansions.map((e) => {
          const slot = slots.find((s) => s.id === e.id);
          const tpl = slot?.floorTemplate ? floorTemplateOf(slot.floorTemplate) : null;
          const level = slot?.level ?? 0;
          const name = tpl ? `Floor ${level}: ${tpl.name}` : e.name;
          const blurb = tpl?.blurb ?? 'One more room, empty and ready to furnish.';
          return (
            <li key={e.id} className="hp-slot" data-owned={e.owned} data-focus={focusId === e.id}>
              <div className="hp-slot-text">
                <strong>{name}</strong>
                <span>{e.owned ? 'Yours' : blurb}</span>
              </div>
              {e.owned ? (
                <span className="hp-owned">Owned</span>
              ) : (
                <button
                  type="button"
                  className="compact"
                  autoFocus={focusId === e.id}
                  data-poor={!e.canAfford}
                  onClick={() =>
                    onBuy({ kind: 'slot', id: e.id, level, name, price: e.price, blurb })
                  }
                >
                  <Icon icon={Bean} size={14} />
                  {formatBeans(e.price)}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Houses({
  view,
  busy,
  onMove,
}: {
  view: HomeView;
  busy: boolean;
  onMove(tier: TierId): void;
}) {
  if (view.houses.length < 2) return null;
  return (
    <section className="hp-section" aria-label="Your houses">
      <h3>Your houses</h3>
      <p className="hp-carry">
        Live in any house you own. Moving is free, and each house keeps its furniture, paint and
        work spots for when you come back.
      </p>
      <ul className="hp-houses">
        {[...view.houses].reverse().map((h) => (
          <li key={h.tier} className="hp-house" data-current={h.current}>
            <img
              className="hp-house-pic"
              src={assetUrl(`ui/tiers/${h.tier}.webp`)}
              alt=""
              draggable={false}
            />
            <div className="hp-slot-text">
              <strong>{h.name}</strong>
              <span>
                {h.current
                  ? 'You live here'
                  : h.newest
                    ? 'Your newest house'
                    : 'Yours, as you left it'}
              </span>
            </div>
            {h.current ? (
              <span className="hp-owned">Home</span>
            ) : (
              <button
                type="button"
                className="compact"
                disabled={busy}
                aria-label={`Move to the ${h.name}`}
                onClick={() => onMove(h.tier)}
              >
                <Icon icon={DoorOpen} size={14} />
                Move here
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function HousePanel({ controller }: { controller: HouseController }) {
  const saved = useSyncExternalStore(controller.subscribeHome, controller.getHome);
  // the wallet as the economy last told us (the home view's copy only changes when the home does)
  const live = useBeans();
  const view = saved ? { ...saved, wallet: live.ready ? live.wallet : saved.wallet } : null;
  const playUi = usePlayUi();
  const focus = useSyncExternalStore(controller.subscribe, controller.getState).panelFocus;
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const close = () => controller.setPanel(false);

  // an upgrade marker opened the panel on one option: bring it into view
  useEffect(() => {
    document.querySelector('.hp [data-focus="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [focus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pending || message || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' || e.key.toLowerCase() === 'h') {
        e.preventDefault();
        e.stopPropagation();
        controller.setPanel(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [controller, pending, message]);

  if (!view) return null;
  // the ladder goes on from the newest house owned, whichever one the user lives in
  const newest = newestHouse(view);
  const next = TIER_IDS.find((t) => tierRank(t) === tierRank(newest) + 1) ?? null;
  const later = TIER_IDS.filter((t) => tierRank(t) > tierRank(newest) + 1);
  const preview = next ? upgradePreview(view, newest, next) : null;
  const meter = comfortMeter(view.comfort, null);
  const rooms =
    view.blueprint.floors.reduce((n, f) => n + f.rooms.length, 0) + view.layout.expansions.length;
  const things = view.layout.rooms.reduce((n, r) => n + r.items.length, 0);

  const confirmUpgrade = async () => {
    if (pending?.kind !== 'upgrade' || busy) return;
    setBusy(true);
    const tier = pending.tier;
    setPending(null);
    const result = await controller.upgradeTo(tier);
    setBusy(false);
    if (result.ok) playUi('coin');
    else
      setMessage(
        result.code === 'funds'
          ? 'Not enough Beans yet for that upgrade. Nothing was spent.'
          : 'The upgrade did not go through, and nothing was spent.',
      );
  };

  const moveTo = async (tier: TierId) => {
    if (busy) return;
    setBusy(true);
    const result = await controller.moveTo(tier);
    setBusy(false);
    if (!result.ok && result.code !== 'here')
      setMessage('The move did not go through. You are still home, and nothing changed.');
  };

  const confirmSlot = async () => {
    if (pending?.kind !== 'slot' || busy) return;
    setBusy(true);
    const p = pending;
    setPending(null);
    const result = await controller.buyExpansion(p.id, p.level);
    setBusy(false);
    if (result.ok) {
      playUi('coin');
      close();
    } else
      setMessage(
        result.code === 'funds'
          ? 'Not enough Beans yet. Nothing was spent.'
          : 'That did not go through, and nothing was spent.',
      );
  };

  return (
    <div className="hp" role="dialog" aria-label="Your house">
      <button
        type="button"
        className="ghost icon-button compact hp-close"
        aria-label="Close"
        onClick={close}
      >
        <Icon icon={X} />
      </button>
      <header className="hp-head">
        <div className="hp-kicker">Your house</div>
        <h2>{view.blueprint.name}</h2>
        <p className="hp-sub">
          {view.blueprint.floors.length} floor{view.blueprint.floors.length === 1 ? '' : 's'} ·{' '}
          {rooms} rooms · {things} things placed
        </p>
        <ComfortBlock meter={meter} />
      </header>

      <Houses
        view={view}
        busy={busy || !!controller.getState().upgrading}
        onMove={(t) => void moveTo(t)}
      />

      {next && preview ? (
        <section
          className="hp-section"
          aria-label={`Next: ${preview.name}`}
          data-focus={focus?.kind === 'tier'}
        >
          <h3>Next: {preview.name}</h3>
          <TierPicture tier={next} label={`The ${preview.name} from the street`} />
          <p className="hp-carry">{preview.tagline}</p>
          <ul className="hp-adds">
            {preview.adds.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <p className="hp-carry">{preview.carryOver}</p>
          <div className="hp-buy">
            <div className="hp-price">
              <Icon icon={Bean} />
              <strong>{formatBeans(preview.price)}</strong>
              <span>
                {preview.canAfford
                  ? `${formatBeans(preview.after)} left after`
                  : `${formatBeans(preview.shortBy)} more needed`}
              </span>
            </div>
            <button
              type="button"
              disabled={busy || !!controller.getState().upgrading}
              autoFocus={focus?.kind === 'tier'}
              data-poor={!preview.canAfford}
              onClick={() =>
                preview.canAfford
                  ? setPending({ kind: 'upgrade', tier: next })
                  : setMessage(
                      `You need ${formatBeans(preview.shortBy)} more Beans for the ${preview.name}. Beans come from finished work.`,
                    )
              }
            >
              <Icon icon={ArrowUpRight} />
              Upgrade to {preview.name}
            </button>
          </div>
        </section>
      ) : (
        <section className="hp-section">
          <h3>The grandest there is</h3>
          <TierPicture tier={newest} label={`Your ${TIER_NAMES[newest]}`} />
          <p className="hp-carry">
            There is no bigger house.{' '}
            {view.expansions.some((e) => !e.owned)
              ? 'The rooms below are still yours to add.'
              : 'Make it yours in build mode.'}
          </p>
        </section>
      )}

      {later.length > 0 && (
        <p className="hp-later">
          Later: {later.map((t) => `${TIER_NAMES[t]} (${formatBeans(bpPrice(t))})`).join(', ')}
        </p>
      )}

      <Slots view={view} focusId={focus?.kind === 'slot' ? focus.id : null} onBuy={setPending} />

      <p className="hp-foot">
        <Icon icon={Hammer} size={14} />
        Press <kbd>B</kbd> to build: place, paint and pin work spots. Spending always asks first.
      </p>

      {pending?.kind === 'upgrade' && preview && pending.tier === preview.tier && (
        <ConfirmDialog
          title={`Upgrade to the ${preview.name}?`}
          lines={[
            `Costs ${formatBeans(preview.price)} Beans. You have ${formatBeans(preview.balance)}, so ${formatBeans(preview.after)} would be left.`,
            preview.carryOver,
            'The camera pulls back and the new house rises floor by floor. Your agents walk in from the door.',
          ]}
          confirmLabel={`Upgrade for ${formatBeans(preview.price)} Beans`}
          busy={busy}
          onConfirm={() => void confirmUpgrade()}
          onCancel={() => setPending(null)}
        />
      )}
      {pending?.kind === 'slot' && (
        <ConfirmDialog
          title={`${pending.name}?`}
          lines={[
            `Costs ${formatBeans(pending.price)} Beans. You have ${formatBeans(view.wallet.beans)}, so ${formatBeans(Math.max(0, view.wallet.beans - pending.price))} would be left.`,
            pending.blurb,
          ]}
          confirmLabel={`Buy for ${formatBeans(pending.price)} Beans`}
          busy={busy}
          onConfirm={() => void confirmSlot()}
          onCancel={() => setPending(null)}
        />
      )}
      {message && (
        <ConfirmDialog
          title="Not yet"
          lines={[message]}
          confirmLabel="OK"
          messageOnly
          onConfirm={() => setMessage(null)}
          onCancel={() => setMessage(null)}
        />
      )}
    </div>
  );
}

let blueprintPrices: Record<TierId, number> | null = null;
function bpPrice(tier: TierId): number {
  blueprintPrices ??= Object.fromEntries(
    Object.entries(loadBlueprints()).map(([t, bp]) => [t, bp.price]),
  ) as Record<TierId, number>;
  return blueprintPrices[tier];
}

function upgradePreview(view: HomeView, newest: TierId, next: TierId): UpgradePreview {
  if (newest === view.tier) return previewUpgrade(view, next, catalogLookup);
  const bp = loadBlueprints()[newest];
  const from = { ...view.layout, tier: newest, expansions: [], rooms: [] };
  const p = previewUpgrade(
    { tier: newest, blueprint: bp, layout: from, wallet: view.wallet },
    next,
    catalogLookup,
  );
  return {
    ...p,
    carryOver: `Your ${bp.name} moves up with what you bought, the rooms come furnished in the new style, and you move in. The ${view.blueprint.name} stays yours as it is.`,
  };
}
