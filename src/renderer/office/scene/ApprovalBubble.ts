import { Ellipsis } from 'lucide-react';
import type { PendingApproval } from '@shared/agent';
import { AnswerGate } from '@shared/answerGate';
import {
  approvalQuestion,
  approvalReview,
  showHidden,
  SHOWS_CHARS,
  toolLabel,
} from '@shared/approvalText';
import { dangerSentence } from '../../shared/copy';
import { createIcon } from '../../shared/theme/StateBadge';
import { SceneBubble } from './SceneBubble';

export interface BubbleActions {
  allow: (requestId: string) => void;
  deny: (requestId: string) => void;
  more: () => void;
}

export class ApprovalBubble extends SceneBubble {
  private readonly title: HTMLDivElement;
  private readonly verb: HTMLSpanElement;
  private readonly space: Text;
  private readonly subject: HTMLElement;
  private readonly danger: HTMLDivElement;
  private readonly dangerText: HTMLSpanElement;
  private readonly note: HTMLDivElement;
  private readonly allowButton: HTMLButtonElement;
  private readonly denyButton: HTMLButtonElement;
  private readonly gate = new AnswerGate();
  private requestId: string | null = null;
  private first: PendingApproval | null = null;
  // The shown request cannot be answered from here (it is too long, or has more than the bubble
  // shows)
  private review = false;

  constructor(layer: HTMLElement, accent: string, actions: BubbleActions) {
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

    this.note = document.createElement('div');
    this.note.className = 'ab-note';
    this.note.style.display = 'none';

    const row = document.createElement('div');
    row.className = 'ab-actions';
    const allow = this.button('allow compact ab-allow', 'Allow', () => {
      const id = this.requestId;
      if (!id) return;
      if (this.review)
        actions.more(); // nothing is answered: the full card is in the chat
      else if (this.gate.answer(id)) actions.allow(id);
    });
    const deny = this.button('danger compact ab-deny', 'Deny', () => {
      const id = this.requestId;
      if (id && this.gate.answer(id)) actions.deny(id);
    });
    this.allowButton = allow;
    this.denyButton = deny;
    this.gate.subscribe(() => this.syncButtons());
    const more = this.button('ghost compact icon-button ab-more', '', () => actions.more());
    more.append(createIcon(Ellipsis, 16, 2.25));
    more.setAttribute('aria-label', 'More');
    more.setAttribute('data-tip', 'Open the chat');
    row.append(allow, deny, more);
    full.append(this.title, this.danger, this.note, row);

    this.card.append(full);
  }

  private button(className: string, text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    if (text) b.append(text);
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
      const need = approvalReview(first, SHOWS_CHARS.bubble);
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
      this.title.setAttribute('data-tip-side', 'bottom');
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
