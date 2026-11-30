import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_EVENTS } from '@shared/external';
import { addEntries, lineDiff, parseSettings, removeEntries } from './claudeSettings';
import { editSettingsText, spliceAdd, spliceRemove } from './hookSplice';
import { applyEdits, locate, removeChildren } from './jsonSplice';

const COMMAND = 'C:/Users/me/crew/crew-external-hook/hook.cmd';

const FIXTURES: Record<string, string> = {
  'compact one line':
    '{"model":"haiku","hooks":{"Stop":[{"hooks":[{"type":"command","command":"x"}]}]}}',
  'hand formatted, mixed': `{
  "model": "haiku",
  "permissions": { "allow": ["Bash(npm test)"] },
  "hooks": {
    "Stop": [{ "hooks": [{ "type": "command", "command": "echo owner-stop" }] }]
  }
}
`,
  'tabs and CRLF':
    '{\r\n\t"model": "haiku",\r\n\t"hooks": {\r\n\t\t"Stop": [\r\n\t\t\t{ "hooks": [{ "type": "command", "command": "x" }] }\r\n\t\t]\r\n\t}\r\n}\r\n',
  'four spaces, no hooks key':
    '{\n    "model": "haiku",\n    "env": {\n        "A": "1"\n    }\n}\n',
  'empty object': '{}',
  'empty hooks object': '{\n  "hooks": {}\n}\n',
  'empty event list': '{\n  "hooks": {\n    "Stop": []\n  }\n}\n',
  'owner hooks on several of our events': `{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [{ "type": "command", "command": "a" }] },
      { "matcher": "Write", "hooks": [{ "type": "command", "command": "b" }] }
    ],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "c" }] }]
  },
  "model": "sonnet"
}
`,
  'unusual strings':
    '{\n  "note": "a } and ] and \\" and , inside",\n  "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "say \\"hi\\" ]}" } ] } ] }\n}\n',
};

const EMPTY_HOOKS = new Set(['empty hooks object', 'empty event list']);

const expectedInstall = (text: string) => {
  const parsed = parseSettings(text);
  if (!parsed.ok) throw new Error('fixture is not valid');
  const cleaned = removeEntries(parsed.data);
  if (!cleaned.ok) throw new Error('unexpected');
  const merged = addEntries(cleaned.data, COMMAND);
  if (!merged.ok) throw new Error('unexpected');
  return merged.data;
};

describe("text-level install keeps the owner's formatting", () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    it(`${name}: the result is the same content as the object-level merge`, () => {
      const edited = editSettingsText(text, 'install', COMMAND);
      if (!edited.ok) throw new Error(edited.error);
      const parsed = parseSettings(edited.text);
      expect(parsed.ok && isDeepStrictEqual(parsed.data, expectedInstall(text))).toBe(true);
    });

    it(`${name}: install then uninstall gives the original bytes back`, () => {
      const installed = editSettingsText(text, 'install', COMMAND);
      if (!installed.ok) throw new Error(installed.error);
      const removed = editSettingsText(installed.text, 'uninstall', COMMAND);
      if (!removed.ok) throw new Error(removed.error);
      // An empty `hooks` the user had written is indistinguishable from one that only held our
      // entries
      if (EMPTY_HOOKS.has(name)) expect(JSON.parse(removed.text)).toEqual({});
      else expect(removed.text).toBe(text);
    });
  }

  it('only adds lines (plus the comma JSON needs after the previous last item)', () => {
    for (const name of ['tabs and CRLF']) {
      const text = FIXTURES[name]!;
      const edited = editSettingsText(text, 'install', COMMAND);
      if (!edited.ok) throw new Error(edited.error);
      const norm = (t: string) => t.split('\r\n').join('\n');
      const lines = lineDiff(norm(text), norm(edited.text)).split('\n');
      lines.forEach((line, i) => {
        if (!line.startsWith('-')) return;
        // a removed line must come back unchanged except for a trailing comma
        const added = lines.slice(i + 1).find((l) => l.startsWith('+'));
        expect(added, `${name}: ${line}`).toBe('+' + line.slice(1) + ',');
      });
      expect(lines.some((l) => l.startsWith('+'))).toBe(true);
    }
  });

  it('leaves the lines it does not touch exactly as written (including one-line objects)', () => {
    const text = FIXTURES['hand formatted, mixed']!;
    const edited = editSettingsText(text, 'install', COMMAND);
    if (!edited.ok) throw new Error(edited.error);
    expect(edited.text).toContain('  "permissions": { "allow": ["Bash(npm test)"] },');
    expect(edited.text).toContain('"command": "echo owner-stop"');
    expect(edited.text.startsWith('{\n  "model": "haiku",')).toBe(true);
  });

  it('keeps the line endings and the tab indentation of the file for what it adds', () => {
    const edited = editSettingsText(FIXTURES['tabs and CRLF']!, 'install', COMMAND);
    if (!edited.ok) throw new Error(edited.error);
    expect(edited.text.replace(/\r\n/g, '')).not.toContain('\n'); // no bare LF was introduced
    expect(edited.text).toContain('\r\n\t\t"PermissionRequest": [');
  });

  it('repairs an outdated install in place (old entries replaced, owner hooks kept)', () => {
    const text = FIXTURES['hand formatted, mixed']!;
    const first = editSettingsText(text, 'install', 'D:/old/crew-external-hook/hook.cmd');
    if (!first.ok) throw new Error(first.error);
    const repaired = editSettingsText(first.text, 'install', COMMAND);
    if (!repaired.ok) throw new Error(repaired.error);
    expect(repaired.text).toContain(COMMAND);
    expect(repaired.text).not.toContain('D:/old');
    expect(repaired.text).toContain('echo owner-stop');
    const parsed = parseSettings(repaired.text);
    expect(parsed.ok && isDeepStrictEqual(parsed.data, expectedInstall(text))).toBe(true);
  });

  it('a hook of ours inside a group shared with the owner is taken out alone', () => {
    const text = `{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          { "type": "command", "command": "mine" },
          { "type": "command", "command": "${COMMAND}" }
        ]
      }
    ]
  }
}
`;
    expect(spliceRemove(text)).toBe(`{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          { "type": "command", "command": "mine" }
        ]
      }
    ]
  }
}
`);
  });

  it('writes a new file with default formatting, and refuses what is not an object', () => {
    const created = editSettingsText(null, 'install', COMMAND);
    expect(created.ok && created.text.startsWith('{\n  "hooks": {')).toBe(true);
    expect(editSettingsText('[1]', 'install', COMMAND)).toMatchObject({ ok: false });
    expect(editSettingsText('{"hooks": 1}', 'install', COMMAND)).toMatchObject({ ok: false });
  });

  it('spliceAdd / spliceRemove are no-ops when there is nothing to do', () => {
    expect(spliceRemove(FIXTURES['hand formatted, mixed']!)).toBe(
      FIXTURES['hand formatted, mixed'],
    );
    const added = spliceAdd('{}', COMMAND, { unit: '  ', eol: '\n' });
    expect(EXTERNAL_EVENTS.every((e) => added.includes(e))).toBe(true);
  });
});

describe('the JSON locator', () => {
  it('finds members and elements with exact spans, even with tricky strings', () => {
    const text = '{"a": "x,}]", "b": [1, {"c": null}], "d": {}}';
    const root = locate(text);
    if (root.kind !== 'object') throw new Error('not an object');
    expect(root.members.map((m) => m.key)).toEqual(['a', 'b', 'd']);
    const b = root.members[1]!.value;
    if (b.kind !== 'array') throw new Error('not an array');
    expect(text.slice(b.start, b.end)).toBe('[1, {"c": null}]');
    expect(text.slice(b.elements[1]!.start, b.elements[1]!.end)).toBe('{"c": null}');
  });

  it('removes children without leaving commas or blank lines', () => {
    const text = '[\n  1,\n  2,\n  3\n]';
    const arr = locate(text);
    expect(applyEdits(text, removeChildren(arr, [0]))).toBe('[\n  2,\n  3\n]');
    expect(applyEdits(text, removeChildren(arr, [2]))).toBe('[\n  1,\n  2\n]');
    expect(applyEdits(text, removeChildren(arr, [1, 2]))).toBe('[\n  1\n]');
    expect(applyEdits(text, removeChildren(arr, [0, 2]))).toBe('[\n  2\n]');
    expect(JSON.parse(applyEdits(text, removeChildren(arr, [0, 1, 2])))).toEqual([]);
  });
});
