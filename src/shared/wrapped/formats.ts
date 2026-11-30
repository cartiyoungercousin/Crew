// The picture sizes Crew Wrapped can be exported at, one per place people post

export const SHARE_FORMAT_IDS = ['story', 'post', 'x', 'linkedin', 'square'] as const;
export type ShareFormatId = (typeof SHARE_FORMAT_IDS)[number];

export type CardLayout = 'story' | 'tall' | 'wide' | 'square';

export interface ShareFormat {
  id: ShareFormatId;
  label: string;
  hint: string;
  // Part of the saved file's name.
  slug: string;
  width: number;
  height: number;
  layout: CardLayout;
  designWidth: number;
  safe: { top: number; bottom: number };
}

export const SHARE_FORMATS: Readonly<Record<ShareFormatId, ShareFormat>> = {
  story: {
    id: 'story',
    label: 'Instagram story',
    hint: '1080 x 1920, for a story',
    slug: 'instagram-story',
    width: 1080,
    height: 1920,
    layout: 'story',
    designWidth: 1080,
    safe: { top: 250, bottom: 250 },
  },
  post: {
    id: 'post',
    label: 'Instagram post',
    hint: '1080 x 1350, for a post',
    slug: 'instagram-post',
    width: 1080,
    height: 1350,
    layout: 'tall',
    designWidth: 1080,
    safe: { top: 0, bottom: 0 },
  },
  x: {
    id: 'x',
    label: 'X post',
    hint: '1600 x 900, for a post on X',
    slug: 'x-post',
    width: 1600,
    height: 900,
    layout: 'wide',
    designWidth: 1200,
    safe: { top: 0, bottom: 0 },
  },
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    hint: '1200 x 627, for a LinkedIn post',
    slug: 'linkedin-post',
    width: 1200,
    height: 627,
    layout: 'wide',
    designWidth: 1200,
    safe: { top: 0, bottom: 0 },
  },
  square: {
    id: 'square',
    label: 'Square',
    hint: '1080 x 1080, for any feed',
    slug: 'square',
    width: 1080,
    height: 1080,
    layout: 'square',
    designWidth: 1080,
    safe: { top: 0, bottom: 0 },
  },
};

export const DEFAULT_SHARE_FORMAT: ShareFormatId = 'x';

export function parseShareFormat(raw: unknown): ShareFormatId {
  if (raw === 'landscape') return 'x';
  if (raw === 'portrait') return 'post';
  return SHARE_FORMAT_IDS.find((id) => id === raw) ?? DEFAULT_SHARE_FORMAT;
}

export interface LayoutBox {
  width: number;
  height: number;
  scale: number;
  safeTop: number;
  safeBottom: number;
}

export function layoutBox(id: ShareFormatId): LayoutBox {
  const f = SHARE_FORMATS[id];
  const scale = f.width / f.designWidth;
  return {
    width: f.designWidth,
    height: f.height / scale,
    scale,
    safeTop: f.safe.top / scale,
    safeBottom: f.safe.bottom / scale,
  };
}

export function shareFileName(period: string, now: number, id: ShareFormatId): string {
  const d = new Date(now);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const slug = period
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `crew-wrapped-${slug || 'card'}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${SHARE_FORMATS[id].slug}.png`;
}
