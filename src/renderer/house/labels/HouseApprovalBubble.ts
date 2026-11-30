// The approval bubble in the house (Crew House C7)

import { AnswerGate } from '@shared/answerGate';
import {
  approvalQuestion,
  approvalReview,
  showHidden,
  SHOWS_CHARS,
  toolLabel,
} from '@shared/approvalText';
import type { PendingApproval } from '@shared/agent';
import { dangerSentence } from '../../shared/copy';
import { SceneBubble } from '../../office/scene/SceneBubble';

export interface HouseBubbleActions {
  allow: (requestId: string) => void;
  deny: (requestId: string) => void;
  openInOffice: () => void;
}

export class HouseApprovalBubble extends SceneBubble {
  private readonly title: HTMLDivElement;
  private readonly verb: HTMLSpanElement;
  private readonly subject: HTMLElement;
  private readonly danger: HTMLDivElement;
  private readonly dangerText: HTMLSpanElement;
  private readonly exact: HTMLElement;
  private readonly note: HTMLDivElement;
  private readonly space: Text;
  private readonly allowButton: HTMLButtonElement;
  private readonly denyButton: HTMLButtonElement;
  private readonly gate = new AnswerGate();
  private requestId: string | null = null;
  private first: PendingApproval | null = null;
  private review = false;

  constructor(layer: HTMLElement, accent: string, actions: HouseBubbleActions) {
    super(layer, 'approval', accent);
    const el = this.element;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Approval needed');

    const full = document.createElement('div');
    full.className = 'ab-full';

    this.title = document.createElement('div');
    this.title.className = 'ab-title';
    this.verb = document.createElement('span');
    this.subject = document.createElement('code');
    this.space = document.createTextNode(' ');
    this.title.append(this.verb, this.space, this.subject, '?');

    this.danger = document.createElement('div');
    this.danger.className = 'ab-danger';
    this.dangerText = document.createElement('span');
    this.danger.append(this.dangerText);

    this.exact = document.createElement('code');
    this.exact.className = 'ab-exact';

    this.note = document.createElement('div');
    this.note.className = 'ab-note';
    this.note.style.display = 'none';

    const row = document.createElement('div');
    row.className = 'ab-actions';
    const allow = this.button('allow compact ab-allow', 'Allow', () => {
      const id = this.requestId;
      if (!id) return;
      if (this.review)
        actions.openInOffice(); // nothing is answered: the full card is in the office
      else if (this.gate.answer(id)) actions.allow(id);
    });
    const deny = this.button('danger compact ab-deny', 'Deny', () => {
      const id = this.requestId;
      if (id && this.gate.answer(id)) actions.deny(id);
    });
    this.allowButton = allow;
    this.denyButton = deny;
    this.gate.subscribe(() => this.syncButtons());
    const open = this.button('ghost compact ab-open', 'Open in office', () =>
      actions.openInOffice(),
    );
    row.append(allow, deny, open);
    full.append(this.title, this.danger, this.exact, this.note, row);
    this.card.append(full);
  }

  private button(className: string, text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.append(text);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  private syncButtons(): void {
    const held = this.gate.settling;
    this.allowButton.disabled = held && !this.review;
    this.denyButton.disabled = held;
  }

  get since(): number | null {
    return this.first?.ts ?? null;
  }

  setApproval(approvals: readonly PendingApproval[]): void {
    const first = approvals[0];
    if (!first) {
      this.requestId = null;
      this.first = null;
      this.gate.show(null);
      this.setShown(false);
      return;
    }
    this.first = first;
    if (first.requestId !== this.requestId) {
      this.requestId = first.requestId;
      this.gate.show(first.requestId);
      const { verb, subject } = approvalQuestion(first);
      this.verb.textContent = verb;
      this.space.data = subject === '' ? '' : ' ';
      this.subject.textContent = subject;
      // the exact text under the question: all of it up to what the house card shows, never a
      // silent cut
      const need = approvalReview(first, SHOWS_CHARS.chat);
      const flat = first.target.replace(/\s+/g, ' ').trim();
      this.exact.textContent =
        flat.length > SHOWS_CHARS.chat ? `${flat.slice(0, SHOWS_CHARS.chat - 1)}…` : first.target;
      this.exact.style.display = first.target === '' ? 'none' : '';
      this.exact.setAttribute('data-tip', `${first.tool} in ${first.workspace}`);
      this.review = need.review;
      this.allowButton.textContent = need.review ? 'Review' : 'Allow';
      this.allowButton.setAttribute('data-review', need.review ? 'true' : 'false');
      this.note.textContent = need.note;
      this.note.style.display = need.review ? '' : 'none';
      this.syncButtons();
      this.title.setAttribute(
        'data-tip',
        first.target === '' ? toolLabel(first.tool) : `${first.tool}: ${showHidden(first.target)}`,
      );
      this.dangerText.textContent = first.dangerReason ? dangerSentence(first.dangerReason) : '';
      this.danger.style.display = first.dangerReason ? '' : 'none';
      this.element.dataset.danger = first.dangerReason ? 'true' : 'false';
      this.markDirty();
    }
    this.setShown(true);
  }

  override dispose(): void {
    this.gate.dispose();
    super.dispose();
  }
}
