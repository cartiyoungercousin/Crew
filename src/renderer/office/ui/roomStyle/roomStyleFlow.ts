// The one door to spending Beans in the Room panel: ask first, then confirm

import { STYLE_ERROR_TEXT, type StyleError } from '@shared/roomStyle/style';
import type { RoomStyleResult } from '@shared/roomStyle/ipc';
import type { Purchase } from './roomStyleModel';

export interface FlowState {
  pending: Purchase | null;
  // the spender is running: the dialog cannot be answered twice.
  busy: boolean;
  // Why the last confirm did not go through, in a sentence, or null.
  error: string | null;
}

export type Spender = (purchase: Purchase, requestId: string) => Promise<RoomStyleResult>;

export interface PurchaseFlow {
  get(): FlowState;
  subscribe(listener: () => void): () => void;
  // Open the confirm. Spends nothing.
  ask(purchase: Purchase): void;
  // Close the confirm. Spends nothing.
  cancel(): void;
  confirm(): Promise<RoomStyleResult | null>;
}

export function createPurchaseFlow(
  spend: Spender,
  newRequestId: () => string,
  onDone?: (purchase: Purchase, result: Extract<RoomStyleResult, { ok: true }>) => void,
): PurchaseFlow {
  let state: FlowState = { pending: null, busy: false, error: null };
  const listeners = new Set<() => void>();
  const set = (next: FlowState): void => {
    state = next;
    for (const l of [...listeners]) l();
  };
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ask(purchase) {
      if (state.busy) return;
      set({ pending: purchase, busy: false, error: null });
    },
    cancel() {
      if (state.busy) return;
      set({ pending: null, busy: false, error: null });
    },
    async confirm() {
      const purchase = state.pending;
      if (!purchase || state.busy) return null;
      set({ pending: purchase, busy: true, error: null });
      let result: RoomStyleResult;
      try {
        result = await spend(purchase, newRequestId());
      } catch {
        result = { ok: false, code: 'unavailable' satisfies StyleError };
      }
      if (result.ok) {
        set({ pending: null, busy: false, error: null });
        onDone?.(purchase, result);
      } else {
        set({ pending: purchase, busy: false, error: STYLE_ERROR_TEXT[result.code] });
      }
      return result;
    },
  };
}

export const spendThroughMain: Spender = (purchase, requestId) =>
  purchase.kind === 'level'
    ? window.crew.roomStyle.buyLevel({
        roomId: purchase.roomId,
        toLevel: purchase.toLevel,
        price: purchase.price,
      })
    : window.crew.roomStyle.buyDecor({
        roomId: purchase.roomId,
        ...(purchase.at ? { at: purchase.at } : { slotId: purchase.slotId as string }),
        item: purchase.item,
        variant: purchase.variant,
        price: purchase.price,
        requestId,
        turn: purchase.turn,
      });

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export const purchaseHooks: {
  onDone: ((purchase: Purchase, result: Extract<RoomStyleResult, { ok: true }>) => void) | null;
} = { onDone: null };

// The panel's flow (one per window).
export const purchaseFlow: PurchaseFlow = createPurchaseFlow(spendThroughMain, newId, (p, r) =>
  purchaseHooks.onDone?.(p, r),
);
