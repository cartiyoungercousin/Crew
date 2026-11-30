import { describe, expect, it } from 'vitest';
import { MODEL_NAME_PATTERN as MODEL_PATTERN } from './agentTemplates';
import { ENGINES } from './engines';
import {
  ENGINE_MODELS,
  isListedModel,
  modelChipParts,
  modelChoices,
  modelDescription,
  modelFamilies,
  modelLabel,
  modelNamesEngine,
  modelShortLabel,
} from './models';

describe('the model list (one source for the composer, New agent and agent settings)', () => {
  it('offers Claude Code the four current versions, grouped by family, each with its alias', () => {
    expect(modelFamilies('claude-cli').map((f) => f.name)).toEqual([
      'Fable',
      'Opus',
      'Sonnet',
      'Haiku',
    ]);
    expect(modelChoices('claude-cli').map((c) => [c.id, c.label])).toEqual([
      ['claude-fable-5-2', 'Fable 5.2'],
      ['fable', 'Latest Fable'],
      ['claude-opus-5-5', 'Opus 5.5'],
      ['opus', 'Latest Opus'],
      ['claude-sonnet-5-5', 'Sonnet 5.5'],
      ['sonnet', 'Latest Sonnet'],
      ['claude-haiku-5-5', 'Haiku 5.5'],
      ['haiku', 'Latest Haiku'],
    ]);
    for (const family of modelFamilies('claude-cli'))
      expect(family.choices.map((c) => c.kind)).toEqual(['version', 'alias']);
  });

  it('guesses no versions for Codex and Gemini (their CLIs print no catalogue): default and a typed name only', () => {
    expect(modelChoices('codex-cli')).toEqual([]);
    expect(modelChoices('gemini-cli')).toEqual([]);
    expect(modelChoices(null)).toEqual([]);
  });

  it('lists only ids the CLI accepts, once each', () => {
    for (const engine of ENGINES) {
      const ids = modelChoices(engine).map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(MODEL_PATTERN.test(id), id).toBe(true);
    }
    expect(Object.keys(ENGINE_MODELS).sort()).toEqual([...ENGINES].sort());
  });

  it('tells a listed id from a typed one', () => {
    expect(isListedModel('claude-cli', 'claude-opus-5-5')).toBe(true);
    expect(isListedModel('claude-cli', 'opus')).toBe(true);
    expect(isListedModel('claude-cli', 'claude-opus-5-5[1m]')).toBe(false);
    expect(isListedModel('codex-cli', 'claude-opus-5-5')).toBe(false);
  });
});

describe('model names', () => {
  it('names listed ids, other Claude ids, aliases and anything else', () => {
    expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5');
    expect(modelLabel('claude-fable-5-2')).toBe('Fable 5.2');
    expect(modelLabel('sonnet')).toBe('Latest Sonnet');
    expect(modelLabel('claude-sonnet-5')).toBe('Sonnet 5');
    expect(modelLabel('claude-opus-5-5[1m]')).toBe('Opus 5.5 (1M)');
    expect(modelLabel('sonnet[1m]')).toBe('Latest Sonnet (1M)');
    expect(modelLabel('gpt-5')).toBe('gpt-5');
  });

  it('describes a choice with its id, and the default by whose choice it is', () => {
    expect(modelDescription('claude-opus-5-5', 'Claude Code')).toBe('Opus 5.5 (claude-opus-5-5)');
    expect(modelDescription(null, 'Claude Code')).toBe("Claude Code's default");
    expect(modelDescription('gpt-5', 'Codex')).toBe('gpt-5');
  });
});

describe('modelNamesEngine', () => {
  it('knows a Claude family name says the engine, and nothing else does', () => {
    expect(modelNamesEngine('claude-cli', 'Sonnet 5.5')).toBe(true);
    expect(modelNamesEngine('claude-cli', 'Opus')).toBe(true);
    expect(modelNamesEngine('claude-cli', 'Default')).toBe(false);
    expect(modelNamesEngine('claude-cli', 'Opusish-1')).toBe(false);
    expect(modelNamesEngine('codex-cli', 'gpt-5')).toBe(false);
  });
});

describe('the model chip', () => {
  it('shows the choice, and what the last turn ran on only when it differs', () => {
    expect(modelChipParts(null, null)).toEqual({ main: 'Default', used: null });
    expect(modelChipParts(null, 'claude-opus-5-5')).toEqual({ main: 'Default', used: 'Opus 5.5' });
    expect(modelChipParts('opus', 'claude-opus-5-5')).toEqual({
      main: 'Latest Opus',
      used: 'Opus 5.5',
    });
    expect(modelChipParts('claude-opus-5-5', 'claude-opus-5-5')).toEqual({
      main: 'Opus 5.5',
      used: null,
    });
    expect(modelChipParts('claude-sonnet-5-5', 'claude-opus-5-5')).toEqual({
      main: 'Sonnet 5.5',
      used: 'Opus 5.5',
    });
    // a tight chip: an alias by its family's name, then by the version of that family it ran on
    expect(modelChipParts('opus', null, { short: true })).toEqual({ main: 'Opus', used: null });
    expect(modelChipParts('opus', 'claude-opus-5-5', { short: true })).toEqual({
      main: 'Opus 5.5',
      used: null,
    });
    expect(modelChipParts('opus', 'claude-sonnet-5-5', { short: true })).toEqual({
      main: 'Opus',
      used: 'Sonnet 5.5',
    });
    expect(modelChipParts('claude-opus-5-5', null, { short: true }).main).toBe('Opus 5.5');
    expect(modelShortLabel('haiku')).toBe('Haiku');
    expect(modelChipParts('claude-opus-5-5', '<synthetic>')).toEqual({
      main: 'Opus 5.5',
      used: null,
    });
  });
});
