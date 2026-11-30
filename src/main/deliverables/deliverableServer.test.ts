// The read-only route behind crew-deliverable://

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deliverableUrl } from '@shared/deliverables/ipc';
import { realFileOps } from './fileOps';
import { createDeliverableHandler, idOfUrl, type ServableLookup } from './deliverableServer';
import { resolveServable } from './safeFile';

const ID = (n: number): string => n.toString(16).padStart(24, '0');

let base: string;
let project: string;
let handler: ReturnType<typeof createDeliverableHandler>;
const items = new Map<string, { path: string; name: string }>();

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-route-')));
  project = join(base, 'project');
  mkdirSync(join(project, 'reports'), { recursive: true });
  mkdirSync(join(base, 'outside'));
  const files: [number, string, string | Buffer][] = [
    [1, 'reports/chart.png', Buffer.from('0123456789abcdefghij')],
    [2, 'reports/page.html', '<h1>Hi</h1><script>alert(1)</script>'],
    [3, 'reports/diagram.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'],
    [4, 'reports/notes.md', '# notes'],
    [5, 'reports/paper.pdf', Buffer.from('%PDF-1.4 fake')],
    [6, 'reports/clip.mp4', Buffer.alloc(1000, 7)],
  ];
  for (const [n, rel, content] of files) {
    writeFileSync(join(project, rel), content);
    items.set(ID(n), { path: join(project, rel), name: rel.slice(rel.lastIndexOf('/') + 1) });
  }
  writeFileSync(join(base, 'outside', 'secret.png'), 'secret');
  items.set(ID(7), { path: join(base, 'outside', 'secret.png'), name: 'secret.png' });
  items.set(ID(8), { path: join(project, 'reports', 'gone.png'), name: 'gone.png' });
  const lookup: ServableLookup = (id) => {
    const item = items.get(id);
    if (!item) return { ok: false, code: 'unknown' };
    return resolveServable(
      { source: 'file', ...item },
      {
        roots: [project],
        repliesDir: join(base, 'replies'),
        fs: realFileOps,
        caseInsensitive: process.platform === 'win32',
      },
    );
  };
  handler = createDeliverableHandler(lookup);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const get = (url: string, init: RequestInit = {}) => handler(new Request(url, init));

describe('addresses', () => {
  it('names an item by its id and one decorative file name', () => {
    expect(idOfUrl(deliverableUrl(ID(1), 'chart.png'))).toBe(ID(1));
    expect(idOfUrl(deliverableUrl(ID(1), 'a b.png', 1234))).toBe(ID(1));
    expect(idOfUrl(`crew-deliverable://${ID(1)}`)).toBe(ID(1));
  });

  it('refuses another scheme, a path instead of an id, a deeper path, credentials and a port', () => {
    expect(idOfUrl('https://example.com/a.png')).toBeNull();
    expect(idOfUrl('crew-asset://audio/music.mp3')).toBeNull();
    expect(idOfUrl('crew-deliverable://C:/Users/me/a.png')).toBeNull();
    expect(idOfUrl('crew-deliverable://reports/chart.png')).toBeNull();
    expect(idOfUrl(`crew-deliverable://${ID(1)}/a/b/c.png`)).toBeNull();
    expect(idOfUrl(`crew-deliverable://user:pw@${ID(1)}/a.png`)).toBeNull();
    expect(idOfUrl(`crew-deliverable://${ID(1)}:99/a.png`)).toBeNull();
    expect(idOfUrl(`crew-deliverable://${'g'.repeat(24)}/a.png`)).toBeNull();
    expect(idOfUrl('not a url')).toBeNull();
  });
});

describe('serving', () => {
  it('serves a picture with its type, size and no guessing', async () => {
    const r = await get(deliverableUrl(ID(1), 'chart.png'));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect(r.headers.get('content-length')).toBe('20');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await r.text()).toBe('0123456789abcdefghij');
  });

  it('serves a byte range so video and audio can seek, and refuses an impossible one', async () => {
    const r = await get(deliverableUrl(ID(1), 'chart.png'), { headers: { range: 'bytes=5-9' } });
    expect(r.status).toBe(206);
    expect(r.headers.get('content-range')).toBe('bytes 5-9/20');
    expect(await r.text()).toBe('56789');
    const bad = await get(deliverableUrl(ID(1), 'chart.png'), {
      headers: { range: 'bytes=500-600' },
    });
    expect(bad.status).toBe(416);
    const video = await get(deliverableUrl(ID(6), 'clip.mp4'), {
      headers: { range: 'bytes=0-99' },
    });
    expect(video.status).toBe(206);
    expect(video.headers.get('content-type')).toBe('video/mp4');
  });

  it('answers HEAD without a body', async () => {
    const r = await get(deliverableUrl(ID(1), 'chart.png'), { method: 'HEAD' });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-length')).toBe('20');
    expect(await r.text()).toBe('');
  });

  it('locks an HTML page and an SVG: no script, no network, no frames, a sandbox', async () => {
    for (const [n, name] of [
      [2, 'page.html'],
      [3, 'diagram.svg'],
    ] as const) {
      const r = await get(deliverableUrl(ID(n), name));
      expect(r.status).toBe(200);
      const csp = r.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain('sandbox');
      expect(csp).not.toMatch(/script-src|connect-src|unsafe-eval/);
      expect(csp).toContain("form-action 'none'");
    }
    expect((await get(deliverableUrl(ID(2), 'page.html'))).headers.get('content-type')).toContain(
      'text/html',
    );
  });

  it('serves a PDF inline, and does not serve text formats (those are read over IPC)', async () => {
    const pdf = await get(deliverableUrl(ID(5), 'paper.pdf'));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toBe('inline');
    expect((await get(deliverableUrl(ID(4), 'notes.md'))).status).toBe(415);
  });
});

describe('refusing', () => {
  it('refuses an id nobody knows, a file that is gone, and a file outside the project', async () => {
    expect((await get(deliverableUrl(ID(99), 'a.png'))).status).toBe(404);
    expect((await get(deliverableUrl(ID(8), 'gone.png'))).status).toBe(404);
    expect((await get(deliverableUrl(ID(7), 'secret.png'))).status).toBe(403);
  });

  it('serves only GET, HEAD and OPTIONS', async () => {
    expect(
      (await get(deliverableUrl(ID(1), 'chart.png'), { method: 'POST', body: 'x' })).status,
    ).toBe(405);
    expect((await get(deliverableUrl(ID(1), 'chart.png'), { method: 'DELETE' })).status).toBe(405);
    expect((await get(deliverableUrl(ID(1), 'chart.png'), { method: 'OPTIONS' })).status).toBe(204);
  });

  it('refuses a malformed address', async () => {
    expect((await get('crew-deliverable://reports/chart.png')).status).toBe(400);
    expect((await get('crew-deliverable://C:/Windows/win.ini')).status).toBe(400);
  });
});
