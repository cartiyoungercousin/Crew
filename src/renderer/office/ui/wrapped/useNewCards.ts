// Which cards to mark as new in the row under the card: the ones unlocked since the window was last
// open.

import { useEffect, useState } from 'react';
import { WRAPPED_CARDS, hasCard } from '@shared/wrapped/cards';
import type { WrappedFeats } from '@shared/wrapped/types';

export function newCards(
  owned: readonly string[],
  seen: readonly string[] | null,
): { fresh: string[]; seen: string[] | null } {
  if (seen === null) return { fresh: [], seen: [...owned] };
  const fresh = owned.filter((id) => !seen.includes(id));
  return { fresh, seen: fresh.length > 0 ? [...seen, ...fresh] : null };
}

export function useNewCards(
  have: { reached: number; feats: WrappedFeats; sure: boolean } | null,
  seen: readonly string[] | null,
  onSeen: (ids: string[]) => void,
): readonly string[] {
  // as it was when the window opened: writing a card down as seen does not take its mark away
  const [before] = useState(seen);
  // (until the rank is known the list is not whole, and a card of a rank would look new a moment
  // later)
  const owned = have?.sure
    ? WRAPPED_CARDS.filter((_, i) => hasCard(i, have.reached, have.feats))
        .map((c) => c.id)
        .join(' ')
    : null;
  const next = owned === null ? null : newCards(owned.split(' '), before);
  useEffect(() => {
    if (next?.seen) onSeen(next.seen);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the cards reached is news
  }, [owned]);
  return next?.fresh ?? [];
}
