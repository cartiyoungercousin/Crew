// The words of the bot street's own UI (Crew House): warm and short

import {
  MAILBOX_CARD,
  MAILBOX_PANEL_BODY,
  MAILBOX_PANEL_TITLE,
  NEIGHBORHOOD_BLURB,
  NEIGHBORHOOD_INVITE,
  NEIGHBORHOOD_INVITE_NOTE,
  STREET_TIP,
} from '@shared/home/bots';
import { PRANK_REPAIR_BEANS } from '@shared/home/botsDamage';

export const STREET_MESSAGES = {
  tip: STREET_TIP,
  mailboxTitle: MAILBOX_PANEL_TITLE,
  mailboxCard: MAILBOX_CARD,
  mailboxBody: MAILBOX_PANEL_BODY,
  neighborhoodTitle: 'Your street',
  neighborhoodBlurb: NEIGHBORHOOD_BLURB,
  invite: NEIGHBORHOOD_INVITE,
  inviteNote: NEIGHBORHOOD_INVITE_NOTE,
  emptyLot: 'An empty lot, waiting for a friend.',
  prankToast: 'A bot sprayed your fence while you were away.',
  repairLabel: `Repair · ${PRANK_REPAIR_BEANS} Beans`,
  leaveLabel: 'Leave it',
  repairConfirmTitle: 'Repair the fence?',
  settingLabel: 'Bots can prank you back',
  settingHelp:
    'While you are in the office a bot may spray a stencil on your fence. Repairing it costs 20 Beans; or leave it and it fades in a day.',
} as const;
