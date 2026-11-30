// the bot street's screens (Crew House)

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { BOT_HOUSES } from '@shared/home/bots';
import { beansStore } from '../../shared/beans/beansStore';
import { Icon } from '../../shared/theme/Icon';
import type { HouseController } from '../HouseController';
import { OWNER_MAIL_REF, type BotNeighborhood } from '../neighborhood/BotNeighborhood';
import { letterFor } from '../neighborhood/ownerMail';
import { STREET_MESSAGES } from '../neighborhood/copy';
import { requestInvite } from '../friendsDoor';
import { payFenceRepair } from '../neighborhood/repairActions';
import { ConfirmDialog } from './ConfirmDialog';
import { ComingSoonPanel } from './ComingSoonPanel';
import { FRIENDS_ENABLED } from '@shared/features';
import { COMING_SOON } from '@shared/house/comingSoon';
import '../neighborhood/neighborhood.css';

const NO_LOTS: readonly never[] = [];

const TIER_NAME: Record<string, string> = {
  cabin: 'Garden Cabin',
  cottage: 'Cottage',
  house: 'Family House',
  villa: 'Villa',
  tower: 'Tower',
  skyscraper: 'Skyscraper',
  estate: 'Grand Estate',
  castle: 'Highmoor Castle',
};

function useBots(controller: HouseController): BotNeighborhood | null {
  return useSyncExternalStore(controller.subscribe, () => controller.bots);
}

export function NeighborhoodUi({ controller }: { controller: HouseController }) {
  const bots = useBots(controller);
  if (!bots) return null;
  return <Inner bots={bots} controller={controller} />;
}

function Inner({ bots, controller }: { bots: BotNeighborhood; controller: HouseController }) {
  const ui = useSyncExternalStore(bots.store.subscribe, bots.store.getState);
  return (
    <>
      {ui.tip && (
        <div className="bn-tip" role="status">
          <span>{ui.tip}</span>
          <button type="button" aria-label="Dismiss" onClick={() => bots.dismissTip()}>
            <Icon icon={X} size={14} />
          </button>
        </div>
      )}
      {ui.mailbox && <MailboxPanel bots={bots} lotId={ui.mailbox.lotId} />}
      {ui.panel && <NeighborhoodPanel bots={bots} controller={controller} />}
      {ui.soon && <ComingSoonPanel onClose={() => bots.setSoon(false)} />}
      {ui.prank && <PrankToast bots={bots} controller={controller} />}
    </>
  );
}

function useEscape(onClose: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
}

function MailboxPanel({ bots, lotId }: { bots: BotNeighborhood; lotId: string }) {
  if (lotId === OWNER_MAIL_REF) return <OwnerMailbox bots={bots} />;
  const bot = BOT_HOUSES.find((b) => b.lotId === lotId);
  // friends are not offered yet: the empty lot's mailbox is the "What's coming" panel itself
  if (!FRIENDS_ENABLED && !bot) return <ComingSoonPanel onClose={() => bots.closeMailbox()} />;
  if (!FRIENDS_ENABLED && bot) return <BotMailbox bots={bots} name={bot.name} />;
  return <InviteMailbox bots={bots} bot={bot ?? null} />;
}

/** The user's own mailbox: today's note from a neighbour (local, picked by the date) */
function OwnerMailbox({ bots }: { bots: BotNeighborhood }) {
  useEscape(() => bots.closeMailbox());
  const letter = useMemo(() => letterFor(new Date(), bots.ownerTier()), [bots]);
  return (
    <div
      className="bn-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && bots.closeMailbox()}
    >
      <section className="bn-panel bn-mailbox" role="dialog" aria-label="Your mailbox">
        <header>
          <h2>Today’s post</h2>
          <button
            type="button"
            className="bn-x"
            aria-label="Close"
            onClick={() => bots.closeMailbox()}
          >
            <Icon icon={X} size={16} />
          </button>
        </header>
        <p className="bn-card">{letter.body}</p>
        <p className="bn-small">From {letter.from}</p>
        <div className="bn-actions">
          <button type="button" className="bn-btn" onClick={() => bots.closeMailbox()}>
            Got it
          </button>
        </div>
      </section>
    </div>
  );
}

function BotMailbox({ bots, name }: { bots: BotNeighborhood; name: string }) {
  useEscape(() => bots.closeMailbox());
  return (
    <div
      className="bn-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && bots.closeMailbox()}
    >
      <section className="bn-panel bn-mailbox" role="dialog" aria-label={`${name}’s mailbox`}>
        <header>
          <h2>{name}</h2>
          <button
            type="button"
            className="bn-x"
            aria-label="Close"
            onClick={() => bots.closeMailbox()}
          >
            <Icon icon={X} size={16} />
          </button>
        </header>
        <p className="bn-card">
          {name} lives here. It is a bot (an NPC, not a real person), so go ahead and prank it.
        </p>
        <p className="bn-small">
          When friends’ houses arrive, a friend’s house can take over this lot.
        </p>
        <div className="bn-actions">
          <button
            type="button"
            className="bn-btn"
            onClick={() => {
              bots.closeMailbox();
              bots.setSoon(true);
            }}
          >
            {COMING_SOON.panelButton}
          </button>
          <button type="button" className="bn-btn" onClick={() => bots.closeMailbox()}>
            Got it
          </button>
        </div>
      </section>
    </div>
  );
}

function InviteMailbox({
  bots,
  bot,
}: {
  bots: BotNeighborhood;
  bot: (typeof BOT_HOUSES)[number] | null;
}) {
  useEscape(() => bots.closeMailbox());
  return (
    <div
      className="bn-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && bots.closeMailbox()}
    >
      <section
        className="bn-panel bn-mailbox"
        role="dialog"
        aria-label={STREET_MESSAGES.mailboxTitle}
      >
        <header>
          <h2>{STREET_MESSAGES.mailboxTitle}</h2>
          <button
            type="button"
            className="bn-x"
            aria-label="Close"
            onClick={() => bots.closeMailbox()}
          >
            <Icon icon={X} size={16} />
          </button>
        </header>
        <p className="bn-card">{STREET_MESSAGES.mailboxCard}</p>
        <p>{STREET_MESSAGES.mailboxBody}</p>
        {bot ? (
          <p className="bn-small">
            {bot.name} lives here for now. It is a bot, so go ahead and prank it.
          </p>
        ) : (
          <p className="bn-small">{STREET_MESSAGES.emptyLot}</p>
        )}
        <div className="bn-actions">
          {!bot && (
            <button
              type="button"
              className="bn-btn bn-invite"
              data-testid="mailbox-invite"
              onClick={() => {
                requestInvite?.();
                bots.closeMailbox();
              }}
            >
              {STREET_MESSAGES.invite}
            </button>
          )}
          <button type="button" className="bn-btn" onClick={() => bots.closeMailbox()}>
            Got it
          </button>
        </div>
      </section>
    </div>
  );
}

function NeighborhoodPanel({
  bots,
  controller,
}: {
  bots: BotNeighborhood;
  controller: HouseController;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const friends = controller.friends;
  const street = useSyncExternalStore(
    friends?.store.subscribe ?? (() => () => undefined),
    () => friends?.store.getState().lots ?? NO_LOTS,
  );
  useEscape(() => bots.setPanel(false));
  return (
    <div
      className="bn-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && bots.setPanel(false)}
    >
      <section className="bn-panel" role="dialog" aria-label={STREET_MESSAGES.neighborhoodTitle}>
        <header>
          <h2>{STREET_MESSAGES.neighborhoodTitle}</h2>
          <button
            type="button"
            className="bn-x"
            aria-label="Close"
            onClick={() => bots.setPanel(false)}
          >
            <Icon icon={X} size={16} />
          </button>
        </header>
        <p>{FRIENDS_ENABLED ? STREET_MESSAGES.neighborhoodBlurb : COMING_SOON.neighborhoodBlurb}</p>
        <ul className="bn-list">
          {street
            .filter((l) => l.kind === 'friend')
            .map((l) => (
              <li key={l.lotId} data-testid={`street-friend-${l.name}`}>
                <span
                  className="bn-dot"
                  aria-hidden="true"
                  style={{ background: 'var(--c-primary)' }}
                />
                <div>
                  <strong>
                    {l.name} <span className="bn-tag">Friend</span>
                  </strong>
                  <span className="bn-small">
                    {TIER_NAME[l.tier] ?? l.tier} ·{' '}
                    {l.state === 'ready'
                      ? l.online
                        ? 'home'
                        : 'not home (their house is still here)'
                      : l.state === 'unavailable'
                        ? 'unavailable'
                        : 'getting ready'}
                  </span>
                </div>
              </li>
            ))}
          {BOT_HOUSES.filter(
            (b) => street.length === 0 || street.some((l) => l.kind === 'bot' && l.name === b.id),
          ).map((b) => (
            <li key={b.id} style={{ ['--accent' as string]: b.accent }}>
              <span className="bn-dot" aria-hidden="true" />
              <div>
                <strong>
                  {b.name} <span className="bn-tag">bot</span>
                </strong>
                <span className="bn-small">
                  {TIER_NAME[b.tier]} · {b.flex}
                </span>
              </div>
            </li>
          ))}
          {(street.length === 0 || street.some((l) => l.kind === 'empty')) && (
            <li className="bn-empty">
              <span className="bn-dot" aria-hidden="true" />
              <div>
                <strong>
                  An empty lot {!FRIENDS_ENABLED && <span className="bn-tag">coming soon</span>}
                </strong>
                <span className="bn-small">
                  {FRIENDS_ENABLED ? STREET_MESSAGES.emptyLot : COMING_SOON.emptyLot}
                </span>
              </div>
            </li>
          )}
        </ul>
        {!FRIENDS_ENABLED && (
          <div className="bn-actions">
            <button
              type="button"
              className="bn-btn bn-primary"
              data-testid="whats-coming"
              onClick={() => {
                bots.setPanel(false);
                bots.setSoon(true);
              }}
            >
              {COMING_SOON.panelButton}
              <span className="bn-soon">Friends’ houses</span>
            </button>
          </div>
        )}
        <div className="bn-actions" hidden={!FRIENDS_ENABLED}>
          <button
            type="button"
            className="bn-btn bn-invite"
            data-testid="invite-friend"
            onClick={() => {
              if (requestInvite) requestInvite();
              setSaid(requestInvite ? null : STREET_MESSAGES.mailboxBody);
              bots.setPanel(false);
            }}
            aria-describedby="bn-invite-note"
          >
            {STREET_MESSAGES.invite}
            <span className="bn-soon">{STREET_MESSAGES.inviteNote}</span>
          </button>
        </div>
        <p id="bn-invite-note" className="bn-small bn-said" role="status">
          {said ?? ''}
        </p>
      </section>
    </div>
  );
}

function PrankToast({ bots, controller }: { bots: BotNeighborhood; controller: HouseController }) {
  const ui = useSyncExternalStore(bots.store.subscribe, bots.store.getState);
  const prank = ui.prank;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallet = useSyncExternalStore(beansStore.subscribe, () => beansStore.getSnapshot());
  const have = wallet.ready ? wallet.wallet.beans : 0;
  const lines = useMemo(
    () =>
      prank
        ? [
            `A real ${prank.cost} Beans, once.`,
            `You have ${have.toLocaleString()} Beans; after this ${Math.max(0, have - prank.cost).toLocaleString()}.`,
          ]
        : [],
    [prank, have],
  );
  if (!prank) return null;
  const pay = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const r = await payFenceRepair(prank.id);
    setBusy(false);
    if (r.ok) bots.repairPrankPaid();
    else
      setError(
        r.code === 'funds'
          ? `You need ${Math.max(0, prank.cost - have)} more Beans.`
          : 'The fence could not be repaired just now.',
      );
  };
  return (
    <>
      <div className="bn-prank" role="alert">
        <span>{prank.text}</span>
        <div className="bn-actions">
          <button
            type="button"
            className="bn-btn bn-primary"
            onClick={() => bots.store.set({ confirmRepair: true })}
          >
            {STREET_MESSAGES.repairLabel}
          </button>
          <button type="button" className="bn-btn" onClick={() => bots.leavePrank()}>
            {STREET_MESSAGES.leaveLabel}
          </button>
        </div>
        {error && <span className="bn-small bn-error">{error}</span>}
      </div>
      {ui.confirmRepair && (
        <ConfirmDialog
          title={STREET_MESSAGES.repairConfirmTitle}
          lines={lines}
          confirmLabel={STREET_MESSAGES.repairLabel}
          busy={busy}
          onConfirm={() => void pay()}
          onCancel={() => bots.store.set({ confirmRepair: false })}
        />
      )}
      {void controller}
    </>
  );
}
