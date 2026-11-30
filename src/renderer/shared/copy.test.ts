import { describe, expect, it } from 'vitest';
import {
  dangerSentence,
  formatAccelerator,
  shortName,
  friendlyError,
  labelRepeatsState,
  stateText,
  stripErrorPrefix,
  shortStatus,
  sliceWhole,
} from './copy';
import { shortTitle } from './labelText';

const hasLoneSurrogate = (s: string): boolean =>
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

describe('cutting text with emoji in it', () => {
  it('sliceWhole never splits a character outside the basic plane', () => {
    expect(sliceWhole('ab🚀cd', 3)).toBe('ab');
    expect(sliceWhole('ab🚀cd', 4)).toBe('ab🚀');
    expect(sliceWhole('abc', 10)).toBe('abc');
    expect(sliceWhole('abc', 0)).toBe('');
  });

  it('short names, statuses and titles end on whole characters', () => {
    expect(hasLoneSurrogate(shortName('abcdefghijklmn🚀🚀🚀'))).toBe(false);
    expect(hasLoneSurrogate(shortStatus('Running abcdefghijklmn🚀🚀🚀'))).toBe(false);
    expect(hasLoneSurrogate(shortTitle('abcdefghijklmnopqr🚀🚀🚀🚀'))).toBe(false);
  });
});

describe('labelRepeatsState (a status line never says the state twice)', () => {
  it('drops a label that only repeats the badge', () => {
    expect(labelRepeatsState('Error', 'error')).toBe(true);
    expect(labelRepeatsState('Hit a snag', 'error')).toBe(true);
    expect(labelRepeatsState('Thinking…', 'thinking')).toBe(true);
    expect(labelRepeatsState('Done.', 'done')).toBe(true);
    expect(labelRepeatsState('', 'idle')).toBe(true);
  });
  it('keeps a label that says more', () => {
    expect(labelRepeatsState('Error: usage limit reached', 'error')).toBe(false);
    expect(labelRepeatsState('Editing webhook.ts', 'running')).toBe(false);
    expect(labelRepeatsState('Waiting for a message', 'idle')).toBe(false);
  });
});

describe('dangerSentence', () => {
  it('turns the policy reasons into sentences', () => {
    expect(dangerSentence('Deletes files')).toBe('This deletes files.');
    expect(dangerSentence('Installs packages')).toBe('This installs packages.');
    expect(dangerSentence('Pushes to a remote (git push)')).toBe(
      'This pushes to a remote (git push).',
    );
    expect(dangerSentence('Uses the network')).toBe('This uses the network.');
  });

  it('keeps noun phrases readable', () => {
    expect(dangerSentence('A very long command (312 characters)')).toBe(
      'Heads up: a very long command (312 characters).',
    );
    expect(dangerSentence('Not a valid URL')).toBe('Heads up: not a valid URL.');
    expect(dangerSentence('The address contains a username or password')).toBe(
      'Heads up: the address contains a username or password.',
    );
  });

  it('is empty for an empty reason and does not double a full stop', () => {
    expect(dangerSentence('  ')).toBe('');
    expect(dangerSentence('Deletes files.')).toBe('This deletes files.');
  });
});

describe('friendlyError', () => {
  it('names the agent for a login problem and offers a fix', () => {
    const e = friendlyError(
      "Claude Code isn't logged in — run `claude` in a terminal and log in.",
      {
        agent: 'Scout',
      },
    );
    expect(e.message).toContain('Scout couldn’t reach Claude Code');
    expect(e.fix?.kind).toBe('recheck-cli');
  });

  it('turns a bare "Error" into a sentence', () => {
    expect(friendlyError('Error', { agent: 'Tester' }).message).toBe(
      'Tester hit a snag and stopped. Send another message to try again.',
    );
    expect(friendlyError('Command failed: `npm test`', { agent: 'Mika' }).message).toContain(
      'A command Mika ran didn’t work',
    );
  });

  it('explains a failed start', () => {
    const e = friendlyError('Could not start Claude Code: spawn claude ENOENT', { agent: 'Mika' });
    expect(e.message).toBe('Mika couldn’t start Claude Code. Is it still installed?');
    expect(e.fix?.kind).toBe('recheck-cli');
  });

  it('strips the Electron wrapper and reads the real message', () => {
    expect(
      friendlyError("Error invoking remote method 'crew:send': Error: Message is empty.").message,
    ).toBe('Type a message first.');
  });

  it('keeps already-human sentences', () => {
    expect(friendlyError('That folder is on a drive that is not connected.').message).toBe(
      'That folder is on a drive that is not connected.',
    );
  });

  it('never shows JSON, stack frames or ids', () => {
    const generic = 'Something went wrong. Give it another try in a moment.';
    expect(friendlyError('{"type":"error","code":500}').message).toBe(generic);
    expect(friendlyError('TypeError: x is undefined\n    at run (file.js:10:5)').message).toBe(
      generic,
    );
    expect(friendlyError('failed for 3f2a9c1e-7b1d-4f5a-9c3e-1a2b3c4d5e6f').message).toBe(generic);
    expect(friendlyError('ERR_CONNECTION_REFUSED').message).toBe(generic);
  });

  it('falls back to the agent word when no name is given', () => {
    expect(friendlyError('Claude Code is not logged in').message).toContain(
      'Your agent couldn’t reach',
    );
  });
});

describe('friendlyError unexpected flag', () => {
  it('marks only the generic apology, so only it offers Send feedback', () => {
    expect(friendlyError('ERR_CONNECTION_REFUSED').unexpected).toBe(true);
    expect(
      friendlyError('That folder is on a drive that is not connected.').unexpected,
    ).toBeUndefined();
    expect(friendlyError('Claude Code is not logged in').unexpected).toBeUndefined();
  });
});

describe('formatAccelerator', () => {
  it('writes the overlay hotkey the way a person would', () => {
    expect(formatAccelerator('CommandOrControl+Alt+O')).toBe('Ctrl+Alt+O');
    expect(formatAccelerator('CommandOrControl+Alt+O', true)).toBe('⌘⌥O');
    expect(formatAccelerator('Shift+F5')).toBe('Shift+F5');
  });
});

describe('shortName', () => {
  it('keeps a short name and takes the first word of a long one', () => {
    expect(shortName('Tester')).toBe('Tester');
    expect(shortName('Bartholomew Fitzwilliam-Montgomery III')).toBe('Bartholomew');
    expect(shortName('  Mika  ')).toBe('Mika');
  });

  it('cuts a single very long word', () => {
    expect(shortName('Supercalifragilisticexpialidocious').length).toBeLessThan(16);
  });
});

describe('small helpers', () => {
  it('names states', () => {
    expect(stateText('needs_approval')).toBe('Needs you');
    expect(stateText('web')).toBe('Browsing');
    expect(stateText('nonsense')).toBe('Idle');
  });

  it('strips an error prefix', () => {
    expect(stripErrorPrefix('Error: Command failed')).toBe('Command failed');
    expect(stripErrorPrefix('Blocked: git push')).toBe('git push');
    expect(stripErrorPrefix('Reading app.ts')).toBe('Reading app.ts');
  });
});

describe('shortStatus', () => {
  it('keeps short statuses whole', () => {
    expect(shortStatus('Editing app.ts')).toBe('Editing app.ts');
    expect(shortStatus('Edit app.ts?')).toBe('Edit app.ts?');
    expect(shortStatus('Planning the work')).toBe('Planning the work');
    expect(shortStatus('Thinking…')).toBe('Thinking…');
  });

  it('cuts to three words with an ellipsis', () => {
    expect(shortStatus('Delegating: Research VRM licensing')).toBe('Delegating: Research VRM…');
  });

  it('treats a code span as one word and drops the backticks', () => {
    expect(shortStatus('Running `npm run build`')).toBe('Running npm run build');
    expect(shortStatus('Running `npm run build --workspaces --if-present`')).toBe(
      'Running npm run build -…',
    );
    expect(shortStatus('Command failed: `npm test`')).toBe('Command failed: npm test');
  });

  it('handles empty input', () => {
    expect(shortStatus('')).toBe('');
    expect(shortStatus('   ')).toBe('');
  });
});
