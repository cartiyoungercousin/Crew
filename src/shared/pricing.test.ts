import { describe, expect, it } from 'vitest';
import {
  PRICE_AS_OF,
  PRICE_SOURCES,
  PRICE_TABLE,
  estimateCost,
  modelKey,
  priceOf,
  usdText,
} from './pricing';

describe('the price table', () => {
  it('has a date, three https sources and sane rows', () => {
    expect(PRICE_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PRICE_SOURCES).toHaveLength(3);
    for (const s of PRICE_SOURCES) expect(s.url).toMatch(/^https:\/\//);
    for (const p of PRICE_TABLE) {
      expect(p.ids.length, p.name).toBeGreaterThan(0);
      for (const n of [p.input, p.output, p.cacheRead, p.cacheWrite])
        expect(n, p.name).toBeGreaterThan(0);
      // reading a cache is never dearer than reading fresh input, writing it is never cheaper
      expect(p.cacheRead, p.name).toBeLessThanOrEqual(p.input);
      expect(p.cacheWrite, p.name).toBeGreaterThanOrEqual(p.input);
    }
  });

  it('lists every model id once', () => {
    const ids = PRICE_TABLE.flatMap((p) => p.ids);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(modelKey(id)).toBe(id);
  });
});

describe('matching a model', () => {
  it('drops a date suffix and a context tag, and matches the id exactly', () => {
    expect(modelKey('Claude-Sonnet-4-5-20250929')).toBe('claude-sonnet-4-5');
    expect(modelKey('claude-opus-4-8[1m]')).toBe('claude-opus-4-8');
    expect(priceOf('claude-sonnet-4-5-20250929')?.name).toBe('Sonnet 4.6 to 4');
    expect(priceOf('claude-sonnet-5-5')?.input).toBe(2);
  });

  it('prices a model the table does not list as nothing, never as its sibling', () => {
    expect(priceOf('gpt-5-codex')).toBeNull();
    expect(priceOf('gpt-5.1-codex-mini')).toBeNull();
    expect(priceOf('sonnet')).toBeNull();
    expect(priceOf('')).toBeNull();
    expect(priceOf(undefined)).toBeNull();
  });
});

describe('estimateCost', () => {
  it('multiplies each kind of token by its own price per million', () => {
    // Sonnet 5.5: $2 in, $10 out, $0.10 cache read, $2.50 cache write
    const est = estimateCost('claude-sonnet-5-5', {
      input: 1_000_000,
      output: 100_000,
      cacheRead: 10_000_000,
      cacheWrite: 400_000,
    });
    expect(est!.usd).toBeCloseTo(2 + 1 + 1 + 1);
    expect(est!.floor).toBe(false);
  });

  it('is null without a model, a price or tokens', () => {
    const u = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
    expect(estimateCost(undefined, u)).toBeNull();
    expect(estimateCost('mystery', u)).toBeNull();
    expect(estimateCost('claude-sonnet-5-5', undefined)).toBeNull();
  });

  it('says a figure is a floor where the maker charges more for long prompts', () => {
    expect(
      estimateCost('claude-haiku-5-5', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })!.floor,
    ).toBe(true);
    expect(
      estimateCost('gemini-2.5-pro', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })!.floor,
    ).toBe(true);
  });
});

describe('usdText', () => {
  it('writes dollars the short way, and a dash for none', () => {
    expect(usdText(0.4213)).toBe('$0.42');
    expect(usdText(0.001)).toBe('<$0.01');
    expect(usdText(0)).toBe('$0.00');
    expect(usdText(1204.4)).toBe('$1,204');
    expect(usdText(null)).toBe('—');
    expect(usdText(Number.NaN)).toBe('—');
  });
});
