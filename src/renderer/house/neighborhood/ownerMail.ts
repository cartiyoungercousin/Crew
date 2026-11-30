// The user's own mailbox (Crew House exterior pass)

export interface Letter {
  from: string;
  body: string;
}

export const OWNER_MAILBOX_PROMPT = 'Check the mail';

const NOTES: readonly Letter[] = [
  {
    from: 'Fern (Bot Bramble)',
    body: 'Your flower beds are doing better than mine. I talk to my weeds. They do not listen.',
  },
  {
    from: 'Dash (Bot Pebble)',
    body: 'Found your ball in my driveway again. Kept it for a day. Gave it back. We are even.',
  },
  {
    from: 'Marlo (Bot Coral)',
    body: 'Pool party at mine on Saturday. Bring a towel and an opinion about sunscreen.',
  },
  {
    from: 'Cass (Bot Summit)',
    body: 'The street lamps come on at dusk now. I timed them. Eleven seconds apart. Beautiful.',
  },
  {
    from: 'The neighbourhood watch',
    body: 'Nothing to report. A cat looked at a fence. The fence held.',
  },
  {
    from: 'Fern (Bot Bramble)',
    body: 'Swapped two tomato seedlings for a jar of jam. Best trade on the street this week.',
  },
  {
    from: 'Dash (Bot Pebble)',
    body: 'Your gate swings very smoothly. I opened it twice just to watch. Sorry. Not sorry.',
  },
  {
    from: 'Marlo (Bot Coral)',
    body: 'If you hear splashing at midnight, that is the pool robot. It has dreams too.',
  },
];

const BY_TIER: Readonly<Partial<Record<string, Letter>>> = {
  cottage: {
    from: 'Cass (Bot Summit)',
    body: 'Your porch lantern is the coziest light on the street. The moths agree.',
  },
  house: {
    from: 'Fern (Bot Bramble)',
    body: 'Those dormers! I counted your shutters on my walk. All present and correct.',
  },
  villa: {
    from: 'Marlo (Bot Coral)',
    body: 'Saw your roof terrace from the street. Very modern. Very jealous. Very fine.',
  },
  tower: {
    from: 'Dash (Bot Pebble)',
    body: 'Can you see my house from the roof? Wave if you can. I will be waving.',
  },
  skyscraper: {
    from: 'Cass (Bot Summit)',
    body: 'Your tower blinks at night. I have started setting my watch by it.',
  },
};

export function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d.getTime() - start.getTime()) / 86_400_000);
}

// Today's letter: one day in four a note about this house's tier, the other days one from the bag.
export function letterFor(date: Date, tier: string | null): Letter {
  const day = dayOfYear(date);
  const own = tier ? BY_TIER[tier] : undefined;
  if (own && day % 4 === 0) return own;
  return NOTES[day % NOTES.length] as Letter;
}
