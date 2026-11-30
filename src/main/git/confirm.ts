declare const tokenBrand: unique symbol;
declare const proofBrand: unique symbol;

export type ConfirmAction =
  | 'remove-worktree'
  | 'force-remove-worktree'
  | 'delete-branch'
  | 'rewind'
  // review desk (B3): commit the turn in the agent's worktree, merge the worktree's branch
  | 'commit-review'
  | 'merge-worktree'
  // GitHub (src/main/github): push the agent's own branch and open a pull request from an accepted
  // review
  | 'create-pr';

/** Opaque on purpose: the only way to get one is mintConfirm() */
export interface ConfirmToken {
  readonly [tokenBrand]: true;
}

export interface ConfirmProof {
  readonly [proofBrand]: true;
  readonly action: ConfirmAction;
  readonly subject: string;
}

interface TokenRecord {
  action: ConfirmAction;
  subject: string;
  spent: boolean;
}

// Keyed by object identity, so a forged `{}` or a copied object is never valid
const issued = new WeakMap<object, TokenRecord>();

export function mintConfirm(action: ConfirmAction, subject: string): ConfirmToken {
  const token = Object.freeze({}) as ConfirmToken;
  issued.set(token, { action, subject, spent: false });
  return token;
}

export function spendConfirm(
  token: unknown,
  action: ConfirmAction,
  subject: string,
): ConfirmProof | null {
  if (typeof token !== 'object' || token === null) return null;
  const record = issued.get(token);
  if (!record || record.spent || record.action !== action || record.subject !== subject) {
    return null;
  }
  record.spent = true;
  return Object.freeze({ action, subject }) as unknown as ConfirmProof;
}
