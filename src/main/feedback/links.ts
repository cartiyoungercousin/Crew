// The two links "Save feedback" can open afterwards: a prefilled email (mailto) and a GitHub "new
// issue" page

import { feedbackSubject } from '@shared/feedback';

const MAILTO_LIMIT = 1900;
const ISSUE_LIMIT = 7000;

export interface LinkInput {
  message: string;
  version: string;
  osLine: string;
  zipName: string | null;
}

function bodyText(input: LinkInput, message: string): string {
  const lines = [message.trim() === '' ? '(please describe what happened)' : message.trim(), ''];
  lines.push(`Crew ${input.version}, ${input.osLine}`);
  if (input.zipName) lines.push(`I saved the details as ${input.zipName} and will attach it.`);
  return lines.join('\n');
}

function fit(message: string, limit: number, make: (message: string) => string): string {
  let current = message.trim();
  let url = make(current);
  if (url.length <= limit) return url;
  let keep = current.length;
  while (url.length > limit && keep > 0) {
    keep = Math.floor(keep * 0.85) - 1;
    current = `${message.trim().slice(0, Math.max(0, keep)).trimEnd()}...`;
    url = make(current);
  }
  return url;
}

export function buildMailto(to: string, input: LinkInput): string {
  const subject = feedbackSubject(input.message, input.version);
  const address = to.trim();
  const make = (message: string) =>
    `mailto:${encodeURIComponent(address).replace(/%40/g, '@')}` +
    `?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText(input, message))}`;
  return fit(input.message, MAILTO_LIMIT, make);
}

// repo is "user/name"; anything else returns null (the button then explains instead of opening a
// wrong page)
export function buildIssueUrl(repo: string, input: LinkInput): string | null {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return null;
  const title = feedbackSubject(input.message, input.version);
  const make = (message: string) =>
    `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(bodyText(input, message))}`;
  return fit(input.message, ISSUE_LIMIT, make);
}

// only these two kinds of address may be handed to the system (never a link made from text a page
// supplied)
export function isAllowedFeedbackLink(url: string): boolean {
  return (
    /^mailto:[^\s]*$/.test(url) ||
    /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/new\?/.test(url)
  );
}
