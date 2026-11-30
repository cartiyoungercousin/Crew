// Text-level install and uninstall of Crew's hook entries

import { isDeepStrictEqual } from 'node:util';
import { EXTERNAL_EVENTS } from '@shared/external';
import {
  addEntries,
  groupFor,
  isOurHook,
  parseSettings,
  removeEntries,
  serializeSettings,
} from './claudeSettings';
import {
  appendChildren,
  applyEdits,
  elementItem,
  locate,
  memberItem,
  removeChildren,
  type Edit,
  type Node,
  type Style,
} from './jsonSplice';

type ObjectNode = Extract<Node, { kind: 'object' }>;
type ArrayNode = Extract<Node, { kind: 'array' }>;

const isObject = (n: Node | undefined): n is ObjectNode => n?.kind === 'object';
const isArray = (n: Node | undefined): n is ArrayNode => n?.kind === 'array';

function splitBom(text: string): { bom: string; body: string } {
  return text.charCodeAt(0) === 0xfeff
    ? { bom: '﻿', body: text.slice(1) }
    : { bom: '', body: text };
}

export function spliceAdd(text: string, command: string, style: Style): string {
  const { bom, body } = splitBom(text);
  if (body.trim() === '') throw new Error('empty file: use a full serialization');
  const root = locate(body);
  if (!isObject(root)) throw new Error('not an object');

  const edits: Edit[] = [];
  const hooks = root.members.find((m) => m.key === 'hooks');
  if (!hooks) {
    const all: Record<string, unknown> = {};
    for (const event of EXTERNAL_EVENTS) all[event] = [groupFor(event, command)];
    edits.push(appendChildren(body, root, [memberItem('hooks', all)], style));
  } else {
    if (!isObject(hooks.value)) throw new Error('hooks is not an object');
    const fresh = [];
    for (const event of EXTERNAL_EVENTS) {
      const group = groupFor(event, command);
      const existing = hooks.value.members.find((m) => m.key === event);
      if (!existing) {
        fresh.push(memberItem(event, [group]));
      } else if (isArray(existing.value)) {
        edits.push(appendChildren(body, existing.value, [elementItem(group)], style));
      } else {
        throw new Error(`${event} is not a list`);
      }
    }
    if (fresh.length > 0) edits.push(appendChildren(body, hooks.value, fresh, style));
  }
  return bom + applyEdits(body, edits);
}

/** Remove Crew's entries from the text. Returns the text unchanged when there are none. */
export function spliceRemove(text: string): string {
  const { bom, body } = splitBom(text);
  if (body.trim() === '') return text;
  const root = locate(body);
  if (!isObject(root)) throw new Error('not an object');
  const hooksIndex = root.members.findIndex((m) => m.key === 'hooks');
  const hooks = root.members[hooksIndex];
  if (!hooks || !isObject(hooks.value)) return text;

  const edits: Edit[] = [];
  const removeEvents: number[] = [];
  hooks.value.members.forEach((event, eventIndex) => {
    if (!isArray(event.value)) return;
    const groups = event.value.elements;
    const removeGroups: number[] = [];
    const innerEdits: Edit[] = [];
    groups.forEach((group, groupIndex) => {
      if (!isObject(group)) return;
      const inner = group.members.find((m) => m.key === 'hooks')?.value;
      if (!isArray(inner)) return;
      const ours: number[] = [];
      inner.elements.forEach((el, i) => {
        if (isOurHook(JSON.parse(body.slice(el.start, el.end)) as unknown)) ours.push(i);
      });
      if (ours.length === 0) return;
      if (ours.length === inner.elements.length) removeGroups.push(groupIndex);
      else innerEdits.push(...removeChildren(inner, ours));
    });
    if (removeGroups.length === 0 && innerEdits.length === 0) return;
    if (removeGroups.length > 0 && removeGroups.length === groups.length) {
      removeEvents.push(eventIndex); // the whole event was ours
      return;
    }
    if (removeGroups.length > 0) edits.push(...removeChildren(event.value, removeGroups));
    edits.push(...innerEdits);
  });

  if (removeEvents.length > 0) {
    if (removeEvents.length === hooks.value.members.length) {
      edits.length = 0; // everything inside hooks was ours: the whole key goes
      edits.push(...removeChildren(root, [hooksIndex]));
    } else {
      // Edits inside an event that is being removed would overlap; none were recorded for those
      edits.push(...removeChildren(hooks.value, removeEvents));
    }
  }
  return edits.length === 0 ? text : bom + applyEdits(body, edits);
}

function styleOf(format: { indent: string | number; eol: '\n' | '\r\n' }): Style {
  return {
    unit: typeof format.indent === 'number' ? ' '.repeat(format.indent) : format.indent,
    eol: format.eol,
  };
}

export type TextEdit = { ok: true; text: string } | { ok: false; error: string };

export function editSettingsText(
  text: string | null,
  mode: 'install' | 'uninstall',
  command: string,
): TextEdit {
  const parsed = parseSettings(text ?? '');
  if (!parsed.ok) return parsed;
  const cleaned = removeEntries(parsed.data);
  if (!cleaned.ok) return cleaned;
  let expected: Record<string, unknown> = cleaned.data;
  if (mode === 'install') {
    const merged = addEntries(cleaned.data, command);
    if (!merged.ok) return merged;
    expected = merged.data;
  }

  // A file that does not exist (or is blank) has no formatting to keep
  if (text === null || text.trim() === '') {
    return { ok: true, text: serializeSettings(expected, parsed.format) };
  }
  try {
    const style = styleOf(parsed.format);
    let next = cleaned.removed > 0 ? spliceRemove(text) : text;
    if (mode === 'install') next = spliceAdd(next, command, style);
    const check = parseSettings(next);
    if (check.ok && isDeepStrictEqual(check.data, expected)) return { ok: true, text: next };
  } catch {
    // fall through to the full re-serialization
  }
  return { ok: true, text: serializeSettings(expected, parsed.format) };
}
