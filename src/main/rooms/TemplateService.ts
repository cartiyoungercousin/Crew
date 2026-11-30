// The user's own agent templates (UTILITY_PASS B8), back end.

import { randomUUID } from 'node:crypto';
import {
  MAX_USER_TEMPLATES,
  isBuiltinTemplateId,
  parseTemplateInput,
  type AgentTemplate,
  type AgentTemplateResult,
} from '@shared/agentTemplates';
import type { SimpleResult } from '@shared/ipc';
import { logError } from '../log';
import type { Db } from '../storage';
import {
  countUserTemplates,
  deleteUserTemplate,
  getUserTemplate,
  insertUserTemplate,
  listUserTemplates,
  updateUserTemplate,
} from '../storage/rooms';

export interface TemplateServiceOptions {
  db: Db;
  onChanged: (templates: AgentTemplate[]) => void;
  now?: () => number;
  newId?: () => string;
}

export class TemplateService {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly options: TemplateServiceOptions) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => `user-${randomUUID().slice(0, 8)}`);
  }

  list(): AgentTemplate[] {
    try {
      return listUserTemplates(this.options.db);
    } catch (error) {
      logError('could not list agent templates:', error);
      return [];
    }
  }

  private changed(): void {
    this.options.onChanged(this.list());
  }

  save(raw: unknown, id?: string): AgentTemplateResult {
    const parsed = parseTemplateInput(raw);
    if (!parsed.ok) return parsed;
    try {
      if (id !== undefined) {
        if (isBuiltinTemplateId(id))
          return { ok: false, error: 'The built-in templates cannot be changed.' };
        const existing = getUserTemplate(this.options.db, id);
        if (!existing) return { ok: false, error: 'That template is gone.' };
        const next: AgentTemplate = { ...existing, ...parsed.input, id, builtin: false };
        updateUserTemplate(this.options.db, next);
        this.changed();
        return { ok: true, template: next };
      }
      if (countUserTemplates(this.options.db) >= MAX_USER_TEMPLATES) {
        return { ok: false, error: `You can keep up to ${MAX_USER_TEMPLATES} templates.` };
      }
      const template: AgentTemplate = { ...parsed.input, id: this.newId(), builtin: false };
      insertUserTemplate(this.options.db, template, this.now());
      this.changed();
      return { ok: true, template };
    } catch (error) {
      logError('could not save the template:', error);
      return { ok: false, error: 'Could not save the template.' };
    }
  }

  delete(id: string): SimpleResult {
    if (isBuiltinTemplateId(id))
      return { ok: false, error: 'The built-in templates cannot be deleted.' };
    try {
      if (!getUserTemplate(this.options.db, id))
        return { ok: false, error: 'That template is gone.' };
      deleteUserTemplate(this.options.db, id);
      this.changed();
      return { ok: true };
    } catch (error) {
      logError('could not delete the template:', error);
      return { ok: false, error: 'Could not delete the template.' };
    }
  }
}
