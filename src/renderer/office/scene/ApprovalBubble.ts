import { Ellipsis } from 'lucide-react';
import type { PendingApproval } from '@shared/agent';
import { approvalQuestion } from '@shared/approvalText';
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
  private readonly subject: HTMLElement;
  private readonly danger: HTMLDivElement;
  private readonly dangerText: HTMLSpanElement;
  private requestId: string | null = null;
  private first: PendingApproval | null = null;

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
    this.title.append(this.verb, ' ', this.subject, '?');

    this.danger = document.createElement('div');
    this.danger.className = 'ab-danger';
    this.dangerText = document.createElement('span');
    this.danger.append(this.dangerText);

    const row = document.createElement('div');
    row.className = 'ab-actions';
    const allow = this.button('allow compact ab-allow', 'Allow', () => {
      if (this.requestId) actions.allow(this.requestId);
    });
    const deny = this.button('danger compact ab-deny', 'Deny', () => {
      if (this.requestId) actions.deny(this.requestId);
    });
    const more = this.button('ghost compact icon-button ab-more', '', () => actions.more());
    more.append(createIcon(Ellipsis, 16, 2.25));
    more.setAttribute('aria-label', 'More');
    more.setAttribute('data-tip', 'Open the chat');
    row.append(allow, deny, more);
    full.append(this.title, this.danger, row);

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

  get since(): number | null {
    return this.first?.ts ?? null;
  }

  setApproval(approvals: readonly PendingApproval[]): void {
    const first = approvals[0];
    if (!first) {
      this.requestId = null;
      this.first = null;
      this.setShown(false);
      return;
    }
    this.first = first;
    if (first.requestId !== this.requestId) {
      this.requestId = first.requestId;
      const { verb, subject } = approvalQuestion(first);
      this.verb.textContent = verb;
      this.subject.textContent = subject;
      this.title.setAttribute('data-tip', `${first.tool}: ${first.target}`);
      this.title.setAttribute('data-tip-side', 'bottom');
      this.dangerText.textContent = first.dangerReason ? dangerSentence(first.dangerReason) : '';
      this.danger.style.display = first.dangerReason ? '' : 'none';
      this.element.dataset.danger = first.dangerReason ? 'true' : 'false';
      this.markDirty();
    }
    this.setShown(true);
  }
}
