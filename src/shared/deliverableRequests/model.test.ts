import { describe, expect, it } from 'vitest';
import type { DeliverableItem } from '../deliverables/types';
import {
  buildInstruction,
  cleanFileName,
  dayWords,
  dueLine,
  duePresets,
  dueProblem,
  fitsRequest,
  fromInputValue,
  isOverdue,
  kindMatches,
  linkChoices,
  matchRequests,
  nameMatches,
  sortRequests,
  statusOf,
  suggestFileName,
  timeWords,
  toInputValue,
} from './model';
import { MAX_DUE_AHEAD_MS, type DeliverableRequest } from './types';

const HOUR = 3_600_000;
// Wednesday 2 December 2026, 10:00 local time
const NOW = new Date(2026, 11, 2, 10, 0, 0).getTime();

function request(over: Partial<DeliverableRequest> = {}): DeliverableRequest {
  return {
    id: 'r1',
    roomId: 'room-1',
    agentId: 'agent-1',
    agentName: 'Maya',
    type: 'report',
    what: 'Compare signups week on week',
    fileName: '',
    dueAt: null,
    status: 'open',
    createdAt: NOW - HOUR,
    sentAt: NOW - HOUR,
    deliveredItemId: null,
    deliveredAt: null,
    overdueNotifiedAt: null,
    updatedAt: NOW - HOUR,
    ...over,
  };
}

function item(over: Partial<DeliverableItem> = {}): DeliverableItem {
  return {
    id: 'a'.repeat(24),
    source: 'file',
    kind: 'report',
    viewer: 'markdown',
    ext: 'md',
    title: 'Signups',
    name: 'signups.md',
    relPath: 'deliverables/signups.md',
    path: '/work/deliverables/signups.md',
    agentId: 'agent-1',
    agentName: 'Maya',
    engine: 'claude-cli',
    roomId: 'room-1',
    project: 'Billing',
    turnId: 't1',
    size: 100,
    excerpt: '',
    prompt: '',
    reason: 'output-folder',
    createdAt: NOW - HOUR / 2,
    updatedAt: NOW - HOUR / 2,
    viewedAt: null,
    pinned: false,
    hidden: false,
    unseen: true,
    missing: false,
    ...over,
  };
}

describe('file names', () => {
  it('keeps a plain name and adds the usual extension when there is none', () => {
    expect(cleanFileName('q3-summary.md', 'report')).toBe('q3-summary.md');
    expect(cleanFileName('q3 summary', 'report')).toBe('q3-summary.md');
    expect(cleanFileName('signups', 'table')).toBe('signups.csv');
    expect(cleanFileName('chart', 'picture')).toBe('chart.png');
    expect(cleanFileName('notes', 'other')).toBe('notes');
  });
  it('says nothing for an empty field and refuses a name that cannot be used', () => {
    expect(cleanFileName('   ', 'report')).toBe('');
    expect(cleanFileName('..', 'report')).toBeNull();
    expect(cleanFileName('.env', 'report')).toBeNull();
    expect(cleanFileName('con.txt', 'report')).toBeNull();
    expect(cleanFileName('x'.repeat(200), 'report')).toBeNull();
  });
  it('never lets a folder through: only the last part of a path is used', () => {
    expect(cleanFileName('../../etc/passwd', 'report')).toBe('passwd.md');
    expect(cleanFileName('C:\\Users\\me\\out.csv', 'table')).toBe('out.csv');
    expect(cleanFileName('a<b>:c.md', 'report')).toBe('abc.md');
  });
  it('suggests a name from the first words', () => {
    expect(suggestFileName('How last week signups compare, in plain words', 'report')).toBe(
      'how-last-week-signups.md',
    );
    expect(suggestFileName('', 'video')).toBe('request.mp4');
    expect(suggestFileName('anything', 'other')).toBe('anything');
  });
});

describe('times', () => {
  it('words a time of day and a day', () => {
    expect(timeWords(new Date(2026, 11, 2, 17, 0).getTime())).toBe('5 pm');
    expect(timeWords(new Date(2026, 11, 2, 9, 30).getTime())).toBe('9:30 am');
    expect(timeWords(new Date(2026, 11, 2, 0, 5).getTime())).toBe('12:05 am');
    expect(dayWords(new Date(2026, 11, 2, 17, 0).getTime(), NOW)).toBe('today, 5 pm');
    expect(dayWords(new Date(2026, 11, 3, 17, 0).getTime(), NOW)).toBe('tomorrow, 5 pm');
    expect(dayWords(new Date(2026, 11, 1, 17, 0).getTime(), NOW)).toBe('yesterday, 5 pm');
    expect(dayWords(new Date(2026, 11, 4, 9, 0).getTime(), NOW)).toBe('Fri, 9 am');
    expect(dayWords(new Date(2026, 11, 20, 9, 0).getTime(), NOW)).toBe('20 Dec, 9 am');
    expect(dayWords(new Date(2027, 0, 5, 9, 0).getTime(), NOW)).toBe('5 Jan 2027, 9 am');
  });
  it('says due or was due', () => {
    expect(dueLine(NOW + HOUR, NOW)).toEqual({ text: 'Due today, 11 am', overdue: false });
    expect(dueLine(NOW - HOUR, NOW)).toEqual({ text: 'Was due today, 9 am', overdue: true });
    expect(dueLine(NOW, NOW).overdue).toBe(true);
  });
  it('offers today 5 pm only while it is still ahead, then tomorrow and in two days at 5 pm', () => {
    const morning = duePresets(NOW);
    expect(morning.map((p) => p.id)).toEqual(['today', 'tomorrow', 'two-days']);
    expect(new Date(morning[0]!.at).getHours()).toBe(17);
    expect(new Date(morning[1]!.at).getDate()).toBe(3);
    expect(new Date(morning[2]!.at).getDate()).toBe(4);
    const late = duePresets(new Date(2026, 11, 2, 16, 50).getTime());
    expect(late.map((p) => p.id)).toEqual(['tomorrow', 'two-days']);
  });
  it('round-trips the value of a date-time field in local time', () => {
    const at = new Date(2026, 11, 3, 17, 5).getTime();
    expect(toInputValue(at)).toBe('2026-12-03T17:05');
    expect(fromInputValue('2026-12-03T17:05')).toBe(at);
    expect(fromInputValue('')).toBeNull();
    expect(fromInputValue('tomorrow')).toBeNull();
  });
  it('refuses a due time a year out or long past', () => {
    expect(dueProblem(NOW + HOUR, NOW)).toBeNull();
    expect(dueProblem(NOW - HOUR, NOW)).toBeNull();
    expect(dueProblem(NOW + MAX_DUE_AHEAD_MS + HOUR, NOW)).not.toBeNull();
    expect(dueProblem(Number.NaN, NOW)).not.toBeNull();
    expect(dueProblem(NOW - 400 * 24 * HOUR, NOW)).not.toBeNull();
  });
});

describe('the words sent to the agent', () => {
  it('names the type, the folder and the exact file name, and the due time', () => {
    const text = buildInstruction(
      {
        type: 'table',
        what: 'Signups by week',
        fileName: 'signups.csv',
        dueAt: new Date(2026, 11, 3, 17, 0).getTime(),
      },
      NOW,
    );
    expect(text).toContain('a table of data');
    expect(text).toContain('What it should cover: Signups by week');
    expect(text).toContain('deliverables/signups.csv');
    expect(text).toContain('tomorrow, 5 pm');
    expect(text).toContain('do not change other files');
  });
  it('asks for a short name and the format when none was given, and leaves out the due line', () => {
    const text = buildInstruction(
      { type: 'pdf', what: 'The plan', fileName: '', dueAt: null },
      NOW,
    );
    expect(text).toContain('a PDF file (.pdf)');
    expect(text).toContain('a deliverables folder');
    expect(text).not.toContain('by ');
  });
  it('says who it was passed from', () => {
    const text = buildInstruction(
      { type: 'report', what: 'x', fileName: '', dueAt: null },
      NOW,
      'Maya',
    );
    expect(text).toContain('passed to you (it was with Maya)');
  });
});

describe('status and overdue', () => {
  it('is overdue only when open, with a due time, and the time has come', () => {
    expect(isOverdue(request({ dueAt: NOW - 1 }), NOW)).toBe(true);
    expect(isOverdue(request({ dueAt: NOW }), NOW)).toBe(true);
    expect(isOverdue(request({ dueAt: NOW + 1 }), NOW)).toBe(false);
    expect(isOverdue(request({ dueAt: null }), NOW)).toBe(false);
    expect(isOverdue(request({ dueAt: NOW - 1, status: 'delivered' }), NOW)).toBe(false);
    expect(isOverdue(request({ dueAt: NOW - 1, status: 'cancelled' }), NOW)).toBe(false);
  });
  it('shows delivered and cancelled as final, then overdue, then in progress, else requested', () => {
    const facts = (working: boolean) => ({ now: NOW, working });
    expect(statusOf(request({ status: 'delivered', dueAt: NOW - 1 }), facts(true))).toBe(
      'delivered',
    );
    expect(statusOf(request({ status: 'cancelled' }), facts(true))).toBe('cancelled');
    expect(statusOf(request({ dueAt: NOW - 1 }), facts(true))).toBe('overdue');
    expect(statusOf(request(), facts(true))).toBe('in_progress');
    expect(statusOf(request(), facts(false))).toBe('requested');
  });
  it('sorts open requests first (overdue, then soonest due, then undated), then delivered, then cancelled', () => {
    const list = [
      request({ id: 'cancelled', status: 'cancelled' }),
      request({ id: 'undated' }),
      request({ id: 'later', dueAt: NOW + 5 * HOUR }),
      request({ id: 'delivered', status: 'delivered', deliveredAt: NOW }),
      request({ id: 'late', dueAt: NOW - HOUR }),
      request({ id: 'soon', dueAt: NOW + HOUR }),
    ];
    expect(sortRequests(list, NOW).map((r) => r.id)).toEqual([
      'late',
      'soon',
      'later',
      'undated',
      'delivered',
      'cancelled',
    ]);
  });
});

describe('which deliverable meets a request', () => {
  it('needs the same agent, a time after the request was sent, and the right kind', () => {
    const r = request();
    expect(fitsRequest(r, item())).toBe(true);
    expect(fitsRequest(r, item({ agentId: 'agent-2' }))).toBe(false);
    expect(fitsRequest(r, item({ updatedAt: r.sentAt! - 1 }))).toBe(false);
    expect(fitsRequest(r, item({ kind: 'image', ext: 'png', name: 'x.png' }))).toBe(false);
    expect(fitsRequest(r, item({ hidden: true }))).toBe(false);
    expect(fitsRequest(r, item({ missing: true }))).toBe(false);
    expect(fitsRequest(r, item({ roomId: 'room-2' }))).toBe(false);
    expect(fitsRequest(r, item({ roomId: null }))).toBe(true);
    expect(fitsRequest(request({ status: 'delivered' }), item())).toBe(false);
    expect(fitsRequest(request({ sentAt: null }), item())).toBe(false);
  });
  it('maps each type onto the kinds and extensions it accepts', () => {
    expect(kindMatches('table', { kind: 'data', ext: 'csv' })).toBe(true);
    expect(kindMatches('table', { kind: 'report', ext: 'md' })).toBe(false);
    expect(kindMatches('picture', { kind: 'image', ext: 'svg' })).toBe(true);
    expect(kindMatches('video', { kind: 'video', ext: 'mp4' })).toBe(true);
    expect(kindMatches('pdf', { kind: 'document', ext: 'pdf' })).toBe(true);
    expect(kindMatches('pdf', { kind: 'document', ext: 'md' })).toBe(false);
    expect(kindMatches('page', { kind: 'document', ext: 'html' })).toBe(true);
    expect(kindMatches('page', { kind: 'document', ext: 'pptx' })).toBe(true);
    expect(kindMatches('page', { kind: 'document', ext: 'pdf' })).toBe(false);
    expect(kindMatches('document', { kind: 'report', ext: 'md' })).toBe(true);
    expect(kindMatches('other', { kind: 'audio', ext: 'mp3' })).toBe(true);
  });
  it('matches the expected file name, with or without its extension, ignoring case', () => {
    expect(nameMatches({ fileName: 'Signups.md' }, { name: 'signups.md' })).toBe(true);
    expect(nameMatches({ fileName: 'signups' }, { name: 'signups.csv' })).toBe(true);
    expect(nameMatches({ fileName: 'signups.md' }, { name: 'signups.csv' })).toBe(false);
    expect(nameMatches({ fileName: '' }, { name: 'signups.md' })).toBe(false);
  });
  it('lets the named file meet the request even when its kind is not the usual one', () => {
    const r = request({ type: 'table', fileName: 'signups.md' });
    expect(fitsRequest(r, item())).toBe(true);
  });
  it('picks the named file over a newer one of the right kind, else the newest', () => {
    const r = request({ fileName: 'weekly.md' });
    const named = item({ id: '1'.repeat(24), name: 'weekly.md', updatedAt: NOW - HOUR / 2 });
    const newer = item({ id: '2'.repeat(24), name: 'other.md', updatedAt: NOW - 1000 });
    expect(matchRequests([r], [newer, named]).get('r1')).toBe(named.id);
    const plain = request();
    expect(matchRequests([plain], [named, newer]).get('r1')).toBe(newer.id);
  });
  it('gives a file to one request only, the oldest asking first', () => {
    const a = request({ id: 'a', sentAt: NOW - 2 * HOUR });
    const b = request({ id: 'b', sentAt: NOW - HOUR });
    const only = item();
    const found = matchRequests([b, a], [only]);
    expect(found.get('a')).toBe(only.id);
    expect(found.has('b')).toBe(false);
    const second = item({ id: '3'.repeat(24), name: 'second.md' });
    const both = matchRequests([a, b], [only, second]);
    expect(new Set(both.values()).size).toBe(2);
  });
  it('does not hand a file to a request when it already met another one', () => {
    const done = request({ id: 'done', status: 'delivered', deliveredItemId: item().id });
    const open = request({ id: 'open' });
    expect(matchRequests([done, open], [item()]).size).toBe(0);
  });
  it('offers the assignee’s files first for a hand link, leaving out ones already linked and hidden ones', () => {
    const mine = item({ id: '4'.repeat(24), updatedAt: NOW - 5000 });
    const theirs = item({ id: '5'.repeat(24), agentId: 'agent-2', updatedAt: NOW - 100 });
    const taken = item({ id: '6'.repeat(24) });
    const hidden = item({ id: '7'.repeat(24), hidden: true });
    const elsewhere = item({ id: '8'.repeat(24), roomId: 'room-2' });
    const choices = linkChoices(
      request(),
      [theirs, mine, taken, hidden, elsewhere],
      new Set([taken.id]),
    );
    expect(choices.map((i) => i.id)).toEqual([mine.id, theirs.id]);
  });
});
