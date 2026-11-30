// "One user action = at most one agent turn", enforced with single-use tickets.

declare const ticketBrand: unique symbol;

/** Opaque on purpose: the only way to get one is mintTicket() or mintArmedTicket() */
export interface UserActionTicket {
  readonly [ticketBrand]: true;
}

export type TicketKind = 'gesture' | 'armed-run';

export interface ArmedTicketInfo {
  grantId: string;
  triggerEventId: string;
  workflowId: string;
}

interface TicketRecord {
  reason: string;
  kind: TicketKind;
  armed: ArmedTicketInfo | null;
  spent: boolean;
}

// Keyed by object identity, so a forged `{}` or a copied object is never valid
const issued = new WeakMap<object, TicketRecord>();

// called by IPC handlers that respond to an user gesture. `reason` is for logs and debugging.
export function mintTicket(reason: string): UserActionTicket {
  const ticket = Object.freeze({}) as UserActionTicket;
  issued.set(ticket, { reason, kind: 'gesture', armed: null, spent: false });
  return ticket;
}

export function mintArmedTicket(info: ArmedTicketInfo): UserActionTicket {
  const ticket = Object.freeze({}) as UserActionTicket;
  issued.set(ticket, { reason: 'armed-run', kind: 'armed-run', armed: { ...info }, spent: false });
  return ticket;
}

export function spendTicket(ticket: unknown): boolean {
  if (typeof ticket !== 'object' || ticket === null) return false;
  const record = issued.get(ticket);
  if (!record || record.spent) return false;
  record.spent = true;
  return true;
}

export function ticketUnspent(ticket: unknown): boolean {
  if (typeof ticket !== 'object' || ticket === null) return false;
  const record = issued.get(ticket);
  return record !== undefined && !record.spent;
}

export function ticketReason(ticket: unknown): string | undefined {
  return typeof ticket === 'object' && ticket !== null ? issued.get(ticket)?.reason : undefined;
}

/** 'gesture' or 'armed-run' (undefined for a forged ticket) */
export function ticketKind(ticket: unknown): TicketKind | undefined {
  return typeof ticket === 'object' && ticket !== null ? issued.get(ticket)?.kind : undefined;
}

export function ticketArmedInfo(ticket: unknown): ArmedTicketInfo | null {
  const record = typeof ticket === 'object' && ticket !== null ? issued.get(ticket) : undefined;
  return record?.armed ? { ...record.armed } : null;
}
