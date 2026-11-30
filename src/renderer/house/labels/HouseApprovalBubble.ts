// The approval bubble in the house (Crew House C7)

import { approvalQuestion } from '@shared/approvalText';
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
  private requestId: string | null = null;
  private first: PendingApproval | null = null;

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
    this.title.append(this.verb, ' ', this.subject, '?');

    this.danger = document.createElement('div');
    this.danger.className = 'ab-danger';
    this.dangerText = document.createElement('span');
    this.danger.append(this.dangerText);

    this.exact = document.createElement('code');
    this.exact.className = 'ab-exact';

    const row = document.createElement('div');
    row.className = 'ab-actions';
    const allow = this.button('allow compact ab-allow', 'Allow', () => {
      if (this.requestId) actions.allow(this.requestId);
    });
    const deny = this.button('danger compact ab-deny', 'Deny', () => {
      if (this.requestId) actions.deny(this.requestId);
    });
    const open = this.button('ghost compact ab-open', 'Open in office', () =>
      actions.openInOffice(),
    );
    row.append(allow, deny, open);
    full.append(this.title, this.danger, this.exact, row);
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
      this.exact.textContent = first.target;
      this.exact.setAttribute('data-tip', `${first.tool} in ${first.workspace}`);
      this.title.setAttribute('data-tip', `${first.tool}: ${first.target}`);
      this.dangerText.textContent = first.dangerReason ? dangerSentence(first.dangerReason) : '';
      this.danger.style.display = first.dangerReason ? '' : 'none';
      this.element.dataset.danger = first.dangerReason ? 'true' : 'false';
      this.markDirty();
    }
    this.setShown(true);
  }
}
