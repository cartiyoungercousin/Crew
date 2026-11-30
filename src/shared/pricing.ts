import type { TokenUsage } from './events';

export const PRICE_AS_OF = '2026-11-23';

export const PRICE_SOURCES: readonly { vendor: string; url: string }[] = [
  { vendor: 'Anthropic', url: 'https://platform.claude.com/docs/en/about-claude/pricing' },
  { vendor: 'OpenAI', url: 'https://developers.openai.com/api/docs/pricing' },
  { vendor: 'Google', url: 'https://aistudio.google.com/docs/pricing' },
];

export interface ModelPrice {
  ids: readonly string[];
  name: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  floor?: true;
}

export const PRICE_TABLE: readonly ModelPrice[] = [
  // ---- Anthropic (cache write = the 5-minute rate
  {
    ids: ['claude-fable-5-2'],
    name: 'Fable 5.2',
    input: 8,
    output: 40,
    cacheRead: 0.2,
    cacheWrite: 10,
  },
  {
    ids: ['claude-fable-5-1'],
    name: 'Fable 5.1',
    input: 10,
    output: 50,
    cacheRead: 0.25,
    cacheWrite: 12.5,
  },
  {
    ids: ['claude-fable-5'],
    name: 'Fable 5',
    input: 10,
    output: 50,
    cacheRead: 1,
    cacheWrite: 12.5,
  },
  {
    ids: ['claude-opus-5-5'],
    name: 'Opus 5.5',
    input: 4,
    output: 20,
    cacheRead: 0.2,
    cacheWrite: 5,
  },
  {
    ids: [
      'claude-opus-5',
      'claude-opus-4-8',
      'claude-opus-4-7',
      'claude-opus-4-6',
      'claude-opus-4-5',
    ],
    name: 'Opus 5 to 4.5',
    input: 5,
    output: 25,
    cacheRead: 0.5,
    cacheWrite: 6.25,
  },
  {
    ids: ['claude-opus-4-1', 'claude-opus-4'],
    name: 'Opus 4.1 and 4',
    input: 15,
    output: 75,
    cacheRead: 1.5,
    cacheWrite: 18.75,
  },
  {
    ids: ['claude-sonnet-5-5'],
    name: 'Sonnet 5.5',
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
  },
  {
    ids: ['claude-sonnet-5'],
    name: 'Sonnet 5',
    input: 2,
    output: 10,
    cacheRead: 0.2,
    cacheWrite: 2.5,
  },
  {
    ids: ['claude-sonnet-4-6', 'claude-sonnet-4-5', 'claude-sonnet-4'],
    name: 'Sonnet 4.6 to 4',
    input: 3,
    output: 15,
    cacheRead: 0.3,
    cacheWrite: 3.75,
  },
  {
    ids: ['claude-haiku-5-5'],
    name: 'Haiku 5.5',
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    floor: true,
  },
  {
    ids: ['claude-haiku-4-5'],
    name: 'Haiku 4.5',
    input: 1,
    output: 5,
    cacheRead: 0.1,
    cacheWrite: 1.25,
  },

  // ---- OpenAI (cached input is cheaper; no charge for writing the cache, so those tokens price as
  // input)
  {
    ids: ['gpt-6.2-astra'],
    name: 'gpt-6.2-astra',
    input: 8,
    output: 40,
    cacheRead: 0.4,
    cacheWrite: 8,
    floor: true,
  },
  {
    ids: ['gpt-6.2-sol', 'gpt-6.1-sol'],
    name: 'gpt-6.x sol',
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2,
    floor: true,
  },
  {
    ids: ['gpt-6-astra'],
    name: 'gpt-6-astra',
    input: 10,
    output: 50,
    cacheRead: 1,
    cacheWrite: 10,
    floor: true,
  },
  {
    ids: ['gpt-6.1-terra'],
    name: 'gpt-6.1-terra',
    input: 1,
    output: 5,
    cacheRead: 0.05,
    cacheWrite: 1,
    floor: true,
  },
  {
    ids: ['gpt-6-luna'],
    name: 'gpt-6-luna',
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.1,
    floor: true,
  },
  {
    ids: ['gpt-6-sol'],
    name: 'gpt-6-sol',
    input: 2,
    output: 10,
    cacheRead: 0.2,
    cacheWrite: 2,
    floor: true,
  },
  {
    ids: ['gpt-5.6-sol'],
    name: 'gpt-5.6-sol',
    input: 4,
    output: 20,
    cacheRead: 0.4,
    cacheWrite: 4,
    floor: true,
  },
  {
    ids: ['gpt-5.6-terra'],
    name: 'gpt-5.6-terra',
    input: 2,
    output: 12,
    cacheRead: 0.2,
    cacheWrite: 2,
    floor: true,
  },
  {
    ids: ['gpt-5.6-luna'],
    name: 'gpt-5.6-luna',
    input: 0.2,
    output: 1.2,
    cacheRead: 0.02,
    cacheWrite: 0.2,
    floor: true,
  },
  {
    ids: ['gpt-5.5'],
    name: 'gpt-5.5',
    input: 5,
    output: 30,
    cacheRead: 0.5,
    cacheWrite: 5,
    floor: true,
  },
  {
    ids: ['gpt-5.4'],
    name: 'gpt-5.4',
    input: 2.5,
    output: 15,
    cacheRead: 0.25,
    cacheWrite: 2.5,
    floor: true,
  },
  {
    ids: ['gpt-5.4-mini'],
    name: 'gpt-5.4-mini',
    input: 0.75,
    output: 4.5,
    cacheRead: 0.075,
    cacheWrite: 0.75,
  },
  {
    ids: ['gpt-5.4-nano'],
    name: 'gpt-5.4-nano',
    input: 0.2,
    output: 1.25,
    cacheRead: 0.02,
    cacheWrite: 0.2,
  },
  {
    ids: ['gpt-5.3-codex'],
    name: 'gpt-5.3-codex',
    input: 1.75,
    output: 14,
    cacheRead: 0.175,
    cacheWrite: 1.75,
  },
  {
    ids: ['gpt-5.2'],
    name: 'gpt-5.2',
    input: 1.75,
    output: 14,
    cacheRead: 0.175,
    cacheWrite: 1.75,
  },
  {
    ids: ['gpt-5.1', 'gpt-5'],
    name: 'gpt-5.1 and gpt-5',
    input: 1.25,
    output: 10,
    cacheRead: 0.125,
    cacheWrite: 1.25,
  },
  {
    ids: ['gpt-5-mini'],
    name: 'gpt-5-mini',
    input: 0.25,
    output: 2,
    cacheRead: 0.025,
    cacheWrite: 0.25,
  },
  {
    ids: ['gpt-5-nano'],
    name: 'gpt-5-nano',
    input: 0.05,
    output: 0.4,
    cacheRead: 0.005,
    cacheWrite: 0.05,
  },

  // ---- Google (paid tier, standard, text
  {
    ids: ['gemini-2.5-pro'],
    name: 'gemini-2.5-pro',
    input: 1.25,
    output: 10,
    cacheRead: 0.125,
    cacheWrite: 1.25,
    floor: true,
  },
  {
    ids: ['gemini-2.5-flash'],
    name: 'gemini-2.5-flash',
    input: 0.3,
    output: 2.5,
    cacheRead: 0.03,
    cacheWrite: 0.3,
  },
  {
    ids: ['gemini-2.5-flash-lite'],
    name: 'gemini-2.5-flash-lite',
    input: 0.1,
    output: 0.4,
    cacheRead: 0.01,
    cacheWrite: 0.1,
  },
  {
    ids: ['gemini-3.1-pro-preview', 'gemini-3.1-pro-preview-customtools'],
    name: 'gemini-3.1-pro',
    input: 2,
    output: 12,
    cacheRead: 0.2,
    cacheWrite: 2,
    floor: true,
  },
  {
    ids: ['gemini-3-flash-preview'],
    name: 'gemini-3-flash',
    input: 0.5,
    output: 3,
    cacheRead: 0.05,
    cacheWrite: 0.5,
  },
  {
    ids: ['gemini-3.1-flash-lite'],
    name: 'gemini-3.1-flash-lite',
    input: 0.25,
    output: 1.5,
    cacheRead: 0.025,
    cacheWrite: 0.25,
  },
  {
    ids: ['gemini-3.5-flash-lite'],
    name: 'gemini-3.5-flash-lite',
    input: 0.3,
    output: 2.5,
    cacheRead: 0.03,
    cacheWrite: 0.3,
  },
];

export function modelKey(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/-\d{8}$/, '');
}

const BY_ID: ReadonlyMap<string, ModelPrice> = new Map(
  PRICE_TABLE.flatMap((p) => p.ids.map((id) => [id, p] as const)),
);

export function priceOf(model: string | undefined): ModelPrice | null {
  if (model === undefined || model === '') return null;
  return BY_ID.get(modelKey(model)) ?? null;
}

export interface CostEstimate {
  usd: number;
  floor: boolean;
}

export function estimateCost(
  model: string | undefined,
  usage: TokenUsage | undefined,
): CostEstimate | null {
  const price = priceOf(model);
  if (!price || !usage) return null;
  const usd =
    (usage.input * price.input +
      usage.output * price.output +
      usage.cacheRead * price.cacheRead +
      usage.cacheWrite * price.cacheWrite) /
    1_000_000;
  return { usd, floor: price.floor === true };
}

export function usdText(usd: number | null): string {
  if (usd === null || !Number.isFinite(usd)) return '—';
  if (usd > 0 && usd < 0.01) return '<$0.01';
  if (usd >= 1000) return `$${Math.round(usd).toLocaleString('en-US')}`;
  return `$${usd.toFixed(2)}`;
}
