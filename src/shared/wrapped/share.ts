import type { CardModel } from './card';

export const SHARE_SITE = 'getcrew.pages.dev';

export const SHARE_TARGETS = ['x', 'linkedin'] as const;
export type ShareTarget = (typeof SHARE_TARGETS)[number];

// The most the line may be (X allows 280, with a link counted as 23).
export const MAX_SHARE_TEXT = 200;

const OPENERS: Record<CardModel['period'], string> = {
  week: 'My week with my AI crew',
  month: 'My month with my AI crew',
  all: 'My time with my AI crew so far',
};

function figures(model: CardModel): string {
  const turns = model.tiles.find((t) => t.id === 'turns')?.value ?? null;
  const unit = (value: string): string => (value === '1' ? 'turn' : 'turns');
  if (model.hero.kind === 'tokens') {
    return [`${model.hero.value} tokens`, turns !== null ? `${turns} ${unit(turns)}` : null]
      .filter((s): s is string => s !== null)
      .join(', ');
  }
  return `${model.hero.value} ${unit(model.hero.value)}`;
}

export function shareText(model: CardModel): string {
  return cleanShareText(
    `${OPENERS[model.period]}: ${figures(model)}. Made with Crew ${SHARE_SITE}`,
  );
}

export function cleanShareText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const plain = Array.from(raw, (ch) => {
    const code = ch.charCodeAt(0);
    // a lone surrogate (a cut emoji) cannot go into an address: it becomes a space like a control
    // character
    if (ch.length === 1 && code >= 0xd800 && code <= 0xdfff) return ' ';
    return code < 32 || code === 127 ? ' ' : ch;
  }).join('');
  const text = plain.replace(/\s+/g, ' ').trim();
  if (text.length <= MAX_SHARE_TEXT) return text;
  // cut on whole characters: half an emoji is a lone surrogate, and encodeURIComponent throws on
  // one
  let cut = MAX_SHARE_TEXT - 3;
  const last = text.charCodeAt(cut - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1;
  return `${text.slice(0, cut).trimEnd()}...`;
}

// The pages that may be opened, and nothing else: the host, the exact path, and whether a `text` is
// carried
const PAGES: Readonly<Record<ShareTarget, { host: string; path: string; carriesText: boolean }>> = {
  x: { host: 'x.com', path: '/intent/post', carriesText: true },
  // LinkedIn has no supported address that takes text alone
  linkedin: { host: 'www.linkedin.com', path: '/feed/', carriesText: false },
};

export function isShareTarget(value: unknown): value is ShareTarget {
  return SHARE_TARGETS.some((t) => t === value);
}

export function shareUrl(target: ShareTarget, text: string): string {
  const page = PAGES[target];
  const base = `https://${page.host}${page.path}`;
  const clean = cleanShareText(text);
  return page.carriesText && clean !== '' ? `${base}?text=${encodeURIComponent(clean)}` : base;
}

export function isAllowedShareUrl(url: unknown): boolean {
  if (typeof url !== 'string' || url.length > 1500) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '')
    return false;
  if (parsed.port !== '' || parsed.hash !== '') return false;
  const target = SHARE_TARGETS.find(
    (t) => PAGES[t].host === parsed.hostname && PAGES[t].path === parsed.pathname,
  );
  if (!target) return false;
  const keys = [...parsed.searchParams.keys()];
  if (!PAGES[target].carriesText) return keys.length === 0;
  return keys.length === 0 || (keys.length === 1 && keys[0] === 'text');
}

// What the window says once the picture is copied and the page is opening.
export const SHARE_HINT = 'Image copied. Paste it into your post.';
