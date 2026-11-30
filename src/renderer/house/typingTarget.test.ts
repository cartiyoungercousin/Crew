// Typing in a field (build mode's room rename field above all) never drives the house

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { roomFieldKey } from './build/roomRename';
import { isTyping, isTypingTarget } from './typingTarget';

const house = resolve(import.meta.dirname);
const read = (rel: string): string => readFileSync(join(house, rel), 'utf8');

const HOUSE_KEYS = [
  'w',
  'a',
  's',
  'd',
  'W',
  'e',
  'E',
  'q',
  'r',
  'f',
  'b',
  'm',
  't',
  'c',
  'n',
  'h',
  'p',
  'v',
  'y',
  'o',
  ' ',
  '1',
  '2',
  '9',
  '0',
  'Enter',
  'Escape',
  'Tab',
  'Delete',
  'Backspace',
  'PageUp',
  'ArrowUp',
  '+',
  '-',
];

const key = (k: string, target: unknown) => ({ key: k, target }) as unknown as KeyboardEvent;

describe('isTypingTarget', () => {
  it('a text input, a textarea, a select and an editable element are typing', () => {
    expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'input' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('the canvas, the page, a button and nothing at all are not', () => {
    expect(isTypingTarget({ tagName: 'CANVAS' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BODY', isContentEditable: false })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget(undefined)).toBe(false);
    expect(isTypingTarget({})).toBe(false);
  });

  it('every house key typed into the rename field counts as typing; on the canvas none does', () => {
    const field = { tagName: 'INPUT', isContentEditable: false };
    const canvas = { tagName: 'CANVAS', isContentEditable: false };
    for (const k of HOUSE_KEYS) {
      expect(isTyping(key(k, field)), `"${k}" in the field`).toBe(true);
      expect(isTyping(key(k, canvas)), `"${k}" on the canvas`).toBe(false);
    }
  });
});

describe('the rename field’s keys', () => {
  it('Enter in the text box saves, Esc anywhere cancels', () => {
    expect(roomFieldKey('Enter', true)).toBe('save');
    expect(roomFieldKey('Escape', true)).toBe('cancel');
    expect(roomFieldKey('Escape', false)).toBe('cancel');
  });

  it('Enter on the field’s Reset button is that button’s (not a save)', () => {
    expect(roomFieldKey('Enter', false)).toBeNull();
  });

  it('every other key is just a letter in the name', () => {
    for (const k of HOUSE_KEYS.filter((k) => k !== 'Enter' && k !== 'Escape'))
      expect(roomFieldKey(k, true), k).toBeNull();
  });
});

describe('the house’s key listeners stand aside while typing', () => {
  // each always-on listener and the guard call that must come before it acts on a key
  const listeners: [file: string, handler: RegExp][] = [
    [
      'HouseController.ts',
      /handleKeyDown = \(e: KeyboardEvent\): void => \{\s*if \(this\.disposed \|\| this\.typing\(e\)/,
    ],
    [
      'player/HousePlayer.ts',
      /onKeyDown = \(e: KeyboardEvent\): void => \{\s*if \([^)]*this\.typing\(e\)/,
    ],
    [
      'build/BuildMode.ts',
      /onKeyDown = \(e: KeyboardEvent\): void => \{\s*if \([^)]*this\.typing\(e\)\)/,
    ],
    ['gadgets/Gadgets.ts', /onKey = \(ev: KeyboardEvent\): void => \{[^}]*isTyping\(ev\)/],
    ['ui/PlayerHud.tsx', /const onKey = \(e: KeyboardEvent\) => \{[^}]*isTyping\(e\)/],
  ];

  it.each(listeners)('%s asks the guard before acting on a key', (file, handler) => {
    expect(read(file)).toMatch(handler);
  });

  it('their private typing() checks are the shared guard', () => {
    for (const file of ['HouseController.ts', 'player/HousePlayer.ts', 'build/BuildMode.ts'])
      expect(read(file), file).toMatch(
        /private typing\(e: KeyboardEvent\): boolean \{\s*return isTyping\(e\);/,
      );
  });

  it('the rename field stops its keys from reaching the window (build mode’s Enter = Done, Esc = leave)', () => {
    const hud = read('ui/BuildHud.tsx');
    const field = hud.slice(hud.indexOf('function RoomNameField'));
    expect(field).toMatch(/onKeyDown=\{\(e\) => \{\s*e\.stopPropagation\(\);/);
    expect(field).toMatch(/onKeyUp=\{\(e\) => e\.stopPropagation\(\)\}/);
    // and it is a labelled text input
    expect(field).toMatch(/<label className="bd-room-label" htmlFor=\{id\}>/);
    expect(field).toMatch(/<input[\s\S]*?id=\{id\}/);
  });
});
