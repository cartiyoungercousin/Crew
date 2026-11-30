import { describe, expect, it } from 'vitest';
import {
  REPORT_MIN_CHARS,
  classifyFile,
  classifyMarked,
  excerptOf,
  fileTitle,
  firstHeading,
  isLongForm,
  promptAsksForReport,
  replyIsReport,
  replyTitle,
} from './detect';

const created = (relPath: string) => classifyFile({ relPath, created: true });
const edited = (relPath: string) => classifyFile({ relPath, created: false });

describe('a file an agent wrote: deliverable or part of the project?', () => {
  it('counts a picture, a video, a sound or a PDF wherever it is, new or changed', () => {
    for (const path of [
      'chart.png',
      'photo.JPG',
      'diagram.svg',
      'demo.mp4',
      'clip.webm',
      'take.mov',
      'voice.mp3',
      'tone.wav',
      'paper.pdf',
      'deck.pptx',
      'memo.docx',
      'sheet.xlsx',
      'docs/figures/arch.png',
    ]) {
      expect(created(path), path).not.toBeNull();
      expect(edited(path), `${path} edited`).not.toBeNull();
    }
    expect(created('chart.png')).toMatchObject({ kind: 'image', reason: 'media' });
    expect(created('demo.mp4')).toMatchObject({ kind: 'video' });
    expect(created('voice.mp3')).toMatchObject({ kind: 'audio' });
    expect(created('sheet.xlsx')).toMatchObject({ kind: 'data' });
    expect(created('deck.pptx')).toMatchObject({ kind: 'document' });
  });

  it('counts a new Markdown, text or CSV file, but not an edit of one that was there', () => {
    expect(created('findings.md')).toMatchObject({ reason: 'output-name' });
    expect(created('notes-on-the-migration.md')).not.toBeNull();
    expect(created('migration-thoughts.md')).toMatchObject({
      kind: 'document',
      reason: 'new-file',
    });
    expect(created('table.csv')).toMatchObject({ kind: 'data', reason: 'new-file' });
    expect(created('draft.txt')).toMatchObject({ reason: 'new-file' });
    expect(edited('migration-thoughts.md')).toBeNull();
    expect(edited('table.csv')).toBeNull();
    // an edit of a file whose name says it is an output is still the same deliverable, rewritten
    expect(classifyFile({ relPath: 'weekly-report.md', created: null })).not.toBeNull();
    expect(edited('weekly-report.md')).toBeNull();
  });

  it('needs a name or a folder that says "output" before an HTML page or a JSON file counts', () => {
    expect(created('report.html')).toMatchObject({ kind: 'report', reason: 'output-name' });
    expect(created('index.html')).toBeNull();
    expect(created('about.html')).toBeNull();
    expect(created('audit-results.json')).toMatchObject({ kind: 'data' });
    expect(created('data.json')).toBeNull();
    expect(created('output/data.json')).toMatchObject({ reason: 'output-folder' });
    expect(created('reports/index.html')).toMatchObject({ reason: 'output-folder' });
  });

  it('calls a document named like a report a Report, and a table stays Data', () => {
    expect(created('q3-summary.md')).toMatchObject({ kind: 'report' });
    expect(created('security-audit.pdf')).toMatchObject({ kind: 'report' });
    expect(created('code-review.html')).toMatchObject({ kind: 'report' });
    expect(created('audit.csv')).toMatchObject({ kind: 'data' });
    expect(created('notes.txt')).toMatchObject({ kind: 'document' });
  });

  it('does not count source code, config, the README, lockfiles or a source tree', () => {
    for (const path of [
      'src/index.ts',
      'src/notes.md',
      'src/assets/logo.png',
      'public/hero.png',
      'static/favicon.svg',
      'tests/fixtures/sample.json',
      'test/snapshot.md',
      'scripts/report.md',
      'README.md',
      'docs/README.md',
      'CHANGELOG.md',
      'CLAUDE.md',
      'AGENTS.md',
      'LICENSE.txt',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'tsconfig.base.json',
      'vite.config.json',
      'requirements.txt',
      'yarn.lock',
      'node_modules/pkg/readme.md',
      'node_modules/pkg/logo.png',
      '.git/info/report.md',
      '.claude/notes.md',
      'dist/report.pdf',
      'build/summary.md',
      '.hidden.png',
      'bundle.min.js',
      'lib/report.html',
      'app/summary.md',
      'main.py',
      'style.css',
    ]) {
      expect(created(path), path).toBeNull();
      expect(edited(path), `${path} edited`).toBeNull();
    }
  });

  it('lets an output folder win over a source tree around it, but never over node_modules or .git', () => {
    expect(created('src/reports/summary.md')).toMatchObject({ reason: 'output-folder' });
    expect(created('public/outputs/chart.png')).toMatchObject({ reason: 'output-folder' });
    expect(created('node_modules/outputs/chart.png')).toBeNull();
    expect(created('.git/reports/x.md')).toBeNull();
  });

  it('accepts a Windows path as a relative path', () => {
    expect(created('reports\\summary.md')).toMatchObject({ reason: 'output-folder' });
    expect(created('src\\index.md')).toBeNull();
  });

  it('refuses an empty or odd path', () => {
    expect(created('')).toBeNull();
    expect(created('noextension')).toBeNull();
    expect(created('a\0b.png')).toBeNull();
  });

  it('classifies a file the owner marked by hand: any viewable type, anywhere', () => {
    expect(classifyMarked('src/assets/logo.png')).toMatchObject({ kind: 'image', reason: 'owner' });
    expect(classifyMarked('notes.md')).toMatchObject({ kind: 'document' });
    expect(classifyMarked('main.py')).toBeNull();
  });
});

describe('a final reply: kept as a Report only when the request asked for one', () => {
  const long = Array.from(
    { length: 24 },
    (_, i) => `Finding ${i + 1}: the settings screen reloads its form twice.`,
  ).join('\n');

  it('knows the plain words of a request for a summary or a report', () => {
    for (const ask of [
      'Summarize the open pull requests',
      'write a report on the failing tests',
      'Review the auth module',
      'audit our dependencies',
      'give me an analysis of the build time',
      'compare the two designs',
      'Research how others do offline sync',
      'write-up of the outage',
      'an overview of the codebase please',
      'status update for the team',
    ]) {
      expect(promptAsksForReport(ask), ask).toBe(true);
    }
    for (const ask of ['fix the failing test', 'rename the button', 'add a dark mode', 'hello']) {
      expect(promptAsksForReport(ask), ask).toBe(false);
    }
  });

  it('is long-form only when it is long and has several lines', () => {
    expect(long.length).toBeGreaterThan(REPORT_MIN_CHARS);
    expect(isLongForm(long)).toBe(true);
    expect(isLongForm('Done. I fixed the test.')).toBe(false);
    expect(isLongForm('word '.repeat(600))).toBe(false); // long, but one line
    expect(isLongForm('a\n'.repeat(10))).toBe(false);
  });

  it('keeps a long reply to a summary request, and only then', () => {
    const ok = { prompt: 'Summarize what changed this week', reply: long, outcome: 'done' };
    expect(replyIsReport(ok)).toBe(true);
    expect(replyIsReport({ ...ok, prompt: 'fix the failing test' })).toBe(false);
    expect(replyIsReport({ ...ok, reply: 'Short answer.' })).toBe(false);
    expect(replyIsReport({ ...ok, outcome: 'error' })).toBe(false);
    expect(replyIsReport({ ...ok, outcome: 'stopped' })).toBe(false);
  });
});

describe('titles and tiles', () => {
  it('takes the first heading of a Markdown text, ignoring headings inside code', () => {
    expect(firstHeading('Intro\n\n## The **real** title\ntext')).toBe('The real title');
    expect(firstHeading('```\n# not a heading\n```\n# After the code')).toBe('After the code');
    expect(firstHeading('no heading here')).toBe('');
  });

  it('titles a Markdown file by its heading and another file by its name', () => {
    expect(fileTitle('/p/reports/q3.md', '# Q3 review\nbody')).toBe('Q3 review');
    expect(fileTitle('/p/reports/q3.md', 'no heading')).toBe('q3.md');
    expect(fileTitle('/p/chart.png', '# not markdown')).toBe('chart.png');
  });

  it('titles a reply by its heading, else its first line of words, else the request', () => {
    expect(replyTitle('# Weekly summary\n\nbody text', 'ask')).toBe('Weekly summary');
    expect(replyTitle('Here is what I found about the build.\nmore', 'ask')).toBe(
      'Here is what I found about the build.',
    );
    expect(replyTitle('\n\n', 'Summarize the PRs\nplease')).toBe('Summarize the PRs');
    expect(replyTitle('', '')).toBe('Reply');
    expect(replyTitle('x'.repeat(300), '').length).toBeLessThanOrEqual(90);
  });

  it('makes a plain excerpt: no marks, no code, no blank lines', () => {
    const text =
      '# Title\n\n- first point\n- second **point**\n\n```js\nconst a = 1;\n```\n1. third';
    expect(excerptOf(text, 200)).toBe('Title\nfirst point\nsecond point\nthird');
    expect(excerptOf('x'.repeat(500), 40).length).toBeLessThanOrEqual(40);
  });
});
