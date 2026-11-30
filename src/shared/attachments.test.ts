import { describe, expect, it } from 'vitest';
import {
  ATTACHMENTS_DIR,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  applyAttachmentCaps,
  attachmentSummary,
  codexImageArgs,
  engineAttachmentPrompt,
  formatBytes,
  isImageName,
  isManagedRel,
  isReferenceSafe,
  problemText,
  problemsText,
  refFromParsed,
  safeFileName,
  sizeFromText,
  splitAttachmentTrailer,
  withAttachmentTrailer,
  type AttachmentRef,
  type TurnAttachment,
} from './attachments';

const ref = (rel: string, size = 2048): AttachmentRef => ({
  rel,
  name: rel.split('/').pop()!,
  size,
  image: isImageName(rel),
});

describe('sizes and names', () => {
  it('writes sizes the way a chip says them', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(812)).toBe('812 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(240 * 1024)).toBe('240 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(MAX_ATTACHMENT_BYTES)).toBe('20 MB');
  });

  it('knows pictures by extension, case-insensitively', () => {
    expect(isImageName('Shot.PNG')).toBe(true);
    expect(isImageName('a.b.jpeg')).toBe(true);
    expect(isImageName('notes.md')).toBe(false);
    expect(isImageName('png')).toBe(false);
  });

  it('makes names safe for a Windows folder, an @path and Codex --image', () => {
    expect(safeFileName('My Screenshot (2).png')).toBe('My-Screenshot-2.png');
    expect(safeFileName('a,b;c.png')).toBe('a-b-c.png');
    expect(safeFileName('C:\\Users\\me\\Pictures\\shot one.png')).toBe('shot-one.png');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('.hidden')).toBe('hidden');
    expect(safeFileName('---')).toBe('file');
    expect(safeFileName('', 'pasted-file')).toBe('pasted-file');
    expect(safeFileName('con.txt')).toBe('file-con.txt');
    expect(safeFileName('NUL')).toBe('file-NUL');
    expect(safeFileName('screenshot é.png')).toBe('screenshot-é.png');
  });

  it('keeps the extension when a long name is cut', () => {
    const name = safeFileName(`${'x'.repeat(200)}.png`);
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.endsWith('.png')).toBe(true);
  });

  it('accepts only references an engine can take as they are', () => {
    expect(isReferenceSafe('src/app.ts')).toBe(true);
    expect(isReferenceSafe(`${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png`)).toBe(true);
    expect(isReferenceSafe('docs/ü/readme.md')).toBe(true);
    for (const bad of [
      '',
      'a b.png',
      'a,b.png',
      '../x',
      'a/../b',
      '/abs/x',
      'C:/x',
      'a//b',
      'dir/',
      'a(1).png',
      'a@b.png',
      'a"b.png',
    ])
      expect(isReferenceSafe(bad), bad).toBe(false);
  });

  it('tells Crew copies from files left in place', () => {
    expect(isManagedRel(`${ATTACHMENTS_DIR}/x/y.png`)).toBe(true);
    expect(isManagedRel('src/y.png')).toBe(false);
    expect(isManagedRel(`${ATTACHMENTS_DIR}-other/y.png`)).toBe(false);
  });
});

describe('the caps: 20 MB a file, 10 files a message', () => {
  it('takes files up to the size cap and refuses the rest, empty files included', () => {
    const r = applyAttachmentCaps(0, [
      { name: 'ok.png', size: MAX_ATTACHMENT_BYTES },
      { name: 'big.zip', size: MAX_ATTACHMENT_BYTES + 1 },
      { name: 'empty.txt', size: 0 },
    ]);
    expect(r.accepted).toEqual([0]);
    expect(r.rejected.map((x) => [x.name, x.problem])).toEqual([
      ['big.zip', 'too-big'],
      ['empty.txt', 'empty'],
    ]);
  });

  it('stops at ten files counting what is already attached', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.txt`, size: 10 }));
    const r = applyAttachmentCaps(7, many);
    expect(r.accepted).toEqual([0, 1, 2]);
    expect(r.rejected).toHaveLength(3);
    expect(r.rejected.every((x) => x.problem === 'too-many')).toBe(true);
    expect(applyAttachmentCaps(MAX_ATTACHMENTS, many).accepted).toEqual([]);
  });

  it('says plainly what was left out', () => {
    expect(problemText('too-big', 'a.zip')).toBe('a.zip is over 20 MB, so it was left out.');
    expect(problemText('too-many', 'b.txt')).toBe(
      'A message can carry 10 files. b.txt was left out.',
    );
    expect(problemsText([])).toBeNull();
    expect(
      problemsText([
        { name: 'a', problem: 'too-big' },
        { name: 'b', problem: 'empty' },
        { name: 'c', problem: 'empty' },
      ]),
    ).toBe('a is over 20 MB, so it was left out. 2 more were left out too.');
  });
});

describe('the trailer a message carries its files in', () => {
  it('round-trips the text and the references', () => {
    const text = withAttachmentTrailer('  look at these  ', [
      ref('src/app.ts', 3000),
      ref(`${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png`, 245123),
    ]);
    expect(text).toBe(
      `look at these\n\nAttached files:\n- src/app.ts (2.9 KB)\n- ${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png (239 KB)`,
    );
    const back = splitAttachmentTrailer(text);
    expect(back.body).toBe('look at these');
    expect(back.files.map((f) => [f.rel, f.name, f.sizeText, f.image])).toEqual([
      ['src/app.ts', 'app.ts', '2.9 KB', false],
      [`${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png`, 'shot.png', '239 KB', true],
    ]);
  });

  it('is the whole message when there is no text', () => {
    const text = withAttachmentTrailer('', [ref('a.md', 10)]);
    expect(text).toBe('Attached files:\n- a.md (10 B)');
    expect(splitAttachmentTrailer(text)).toEqual({
      body: '',
      files: [{ rel: 'a.md', name: 'a.md', sizeText: '10 B', image: false }],
    });
  });

  it('adds nothing when there are no files', () => {
    expect(withAttachmentTrailer('hello', [])).toBe('hello');
  });

  it('leaves a message alone unless the trailer is well formed and at its very end', () => {
    for (const text of [
      'plain words',
      'Attached files:\n- a b.png (1 KB)', // a space in the path
      'Attached files:\n- ../x.png (1 KB)',
      'Attached files:\n- a.png (1 KB)\nand then more words',
      'see Attached files:\n- a.png (1 KB)', // not at the start of a line
      'Attached files:\n',
    ]) {
      expect(splitAttachmentTrailer(text), text).toEqual({ body: text, files: [] });
    }
  });

  it('tolerates the trimming a queue does to a message', () => {
    const text = `${withAttachmentTrailer('hi', [ref('a.md', 10)])}\n\n  `;
    expect(splitAttachmentTrailer(text).files).toHaveLength(1);
    expect(attachmentSummary(text)).toEqual({ body: 'hi', count: 1 });
  });

  it('reads a size back close enough that writing it again gives the same words', () => {
    for (const bytes of [10, 812, 1536, 240 * 1024, 5 * 1024 * 1024, 20 * 1024 * 1024]) {
      const words = formatBytes(bytes);
      expect(formatBytes(sizeFromText(words)), words).toBe(words);
    }
    expect(sizeFromText('big')).toBe(0);
    const [file] = splitAttachmentTrailer(withAttachmentTrailer('x', [ref('a/b.png', 5000)])).files;
    expect(refFromParsed(file!)).toMatchObject({ rel: 'a/b.png', name: 'b.png', image: true });
  });

  it('refuses a trailer with more files than a message may carry', () => {
    const refs = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => ref(`f${i}.txt`, 1));
    const text = withAttachmentTrailer('x', refs);
    expect(splitAttachmentTrailer(text).files).toEqual([]);
  });
});

describe('what each engine is told', () => {
  const file = (rel: string, present = true): TurnAttachment => {
    const name = rel.split('/').pop()!;
    return { rel, name, sizeText: '1 KB', image: isImageName(name), present };
  };
  const files = [
    file('src/app.ts'),
    file(`${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png`),
    file('notes/gone.md', false),
  ];

  it('Claude Code gets @path for every file that is there', () => {
    const prompt = engineAttachmentPrompt('claude-cli', 'what is wrong here?', files);
    expect(prompt.startsWith('what is wrong here?\n\nThe owner attached these files')).toBe(true);
    expect(prompt).toContain('\n@src/app.ts\n');
    expect(prompt).toContain(`\n@${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png\n`);
    expect(prompt).toContain('Read any whose content is not already shown, pictures included.');
    expect(prompt).toContain('notes/gone.md (no longer on disk, so it is not attached)');
    expect(prompt).not.toContain('@notes/gone.md');
  });

  it('Gemini gets @path, but names the git-ignored copies plainly (its @ skips ignored paths)', () => {
    const prompt = engineAttachmentPrompt('gemini-cli', 'x', files);
    expect(prompt).toContain('\n@src/app.ts\n');
    expect(prompt).toContain(`\n${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png\n`);
    expect(prompt).not.toContain(`@${ATTACHMENTS_DIR}`);
    expect(prompt).toContain('If an @ reference is skipped, open the file with your file reader');
  });

  it('Codex gets the paths in plain words, pictures marked as also attached', () => {
    const prompt = engineAttachmentPrompt('codex-cli', 'x', files);
    expect(prompt).not.toContain('@');
    expect(prompt).toContain('\nsrc/app.ts\n');
    expect(prompt).toContain(
      `${ATTACHMENTS_DIR}/20261124-101500-ab12/shot.png (also attached to this message as an image)`,
    );
  });

  it('is only the block when there is no text, and untouched when there are no files', () => {
    expect(
      engineAttachmentPrompt('claude-cli', '', [file('a.md')]).startsWith('The owner attached'),
    ).toBe(true);
    expect(engineAttachmentPrompt('codex-cli', 'just words', [])).toBe('just words');
  });

  it('passes Codex pictures as --image=<file>, the value attached to the flag', () => {
    expect(codexImageArgs(['C:\\w\\a.png', '/w/b.png'])).toEqual([
      '--image=C:\\w\\a.png',
      '--image=/w/b.png',
    ]);
    expect(codexImageArgs([])).toEqual([]);
  });
});
