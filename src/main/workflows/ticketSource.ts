import type { UserActionTicket } from '../agents/tickets';

export type NoTicketReason = 'budget' | 'revoked' | 'usage_limit' | 'global_cap';

export type TicketDraw =
  { ok: true; ticket: UserActionTicket } | { ok: false; reason: NoTicketReason; message: string };

export interface TicketSource {
  take(runId: string): TicketDraw;
  remaining(runId: string): number;
  discard(): void;
}

export function poolSource(tickets: readonly UserActionTicket[]): TicketSource {
  let pool = [...tickets];
  return {
    take: () => {
      const ticket = pool.shift();
      return ticket
        ? { ok: true, ticket }
        : { ok: false, reason: 'budget', message: 'This run used all the turns you confirmed.' };
    },
    remaining: () => pool.length,
    discard: () => {
      pool = [];
    },
  };
}
