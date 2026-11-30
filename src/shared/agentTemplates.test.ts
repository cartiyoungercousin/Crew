import { describe, expect, it } from 'vitest';
import { MODEL_PATTERN } from '../main/agents/cli/buildArgs';
import {
  BUILTIN_AGENT_TEMPLATES,
  MODEL_NAME_PATTERN,
  allTemplates,
  isBuiltinTemplateId,
  parseTemplateInput,
  permissionWords,
  templateById,
} from './agentTemplates';

const good = {
  name: 'Docs',
  role: 'Writer',
  permissionProfile: 'ask',
  model: 'sonnet',
  instructions: 'Write short docs.',
  character: 'people',
};

describe('agent templates', () => {
  it('every built-in is itself a valid template', () => {
    for (const t of BUILTIN_AGENT_TEMPLATES) {
      const parsed = parseTemplateInput({
        name: t.name,
        role: t.role,
        permissionProfile: t.permissionProfile,
        model: t.model,
        instructions: t.instructions,
        character: t.character,
      });
      expect(parsed.ok, t.id).toBe(true);
      expect(t.builtin).toBe(true);
    }
  });

  it('the model rule is the CLI adapter’s rule', () => {
    expect(MODEL_NAME_PATTERN.source).toBe(MODEL_PATTERN.source);
  });

  it('lists the built-ins first, then the owner’s, and finds either', () => {
    const mine = { ...BUILTIN_AGENT_TEMPLATES[0]!, id: 'user-1', builtin: false };
    expect(
      allTemplates([mine])
        .map((t) => t.id)
        .slice(-1),
    ).toEqual(['user-1']);
    expect(templateById('lead')?.role).toBe('Lead');
    expect(templateById('user-1', [mine])?.id).toBe('user-1');
    expect(templateById('nope')).toBeUndefined();
    expect(isBuiltinTemplateId('lead')).toBe(true);
    expect(isBuiltinTemplateId('user-1')).toBe(false);
  });

  it('trims and normalises a good template', () => {
    const parsed = parseTemplateInput({
      ...good,
      name: '  Docs  ',
      model: '',
      instructions: ' x ',
    });
    expect(parsed).toEqual({
      ok: true,
      input: { ...good, name: 'Docs', model: null, instructions: 'x' },
    });
  });

  it('refuses everything that is not a template', () => {
    for (const bad of [
      null,
      [],
      'text',
      { ...good, name: '' },
      { ...good, name: 'x'.repeat(41) },
      { ...good, role: '' },
      { ...good, role: 'r'.repeat(41) },
      { ...good, name: 'a\nb' },
      { ...good, permissionProfile: 'edit_everything' },
      { ...good, model: 'a b' },
      { ...good, model: 5 },
      { ...good, instructions: 'x'.repeat(2001) },
      { ...good, instructions: 'a\u0000b' },
      { ...good, character: 'dragon' },
    ]) {
      expect(parseTemplateInput(bad).ok, JSON.stringify(bad)?.slice(0, 60)).toBe(false);
    }
  });

  it('keeps line breaks in the instructions', () => {
    const parsed = parseTemplateInput({ ...good, instructions: 'one\ntwo' });
    expect(parsed.ok && parsed.input.instructions).toBe('one\ntwo');
  });

  it('says what the permissions mean in two words', () => {
    expect(permissionWords('ask')).toBe('Asks first');
    expect(permissionWords('read_only')).toBe('Read-only');
    expect(permissionWords('plan')).toBe('Plan');
    expect(permissionWords('accept_edits')).toBe('Accept edits');
    expect(permissionWords('auto')).toBe('Auto');
  });
});
