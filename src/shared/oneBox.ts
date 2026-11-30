import { isExternalAgent, type AgentState } from './agent';
import { attentionOf } from './monitor';
import { MAX_ROOM_NAME, projectSlug, type ProjectTemplateId, type Room } from './rooms';
import { isWorkingVisual } from './seatPlan';

// Words that start a sentence without being part of the name ("I want to build a ...").
const LEAD_IN =
  /^(?:(?:please|hey|hi|ok|okay|so|um|uh)[\s,]+)*(?:(?:can|could|would|will) you (?:please )?|i(?:'|’)?d like to |i would like to |i want to |i wanna |i need to |i(?:'|’)?m (?:going to|trying to|making|building|working on) |i am (?:going to|trying to|making|building|working on) |we (?:want|need) to |let(?:'|’)?s |help me |help us )*/i;

const ACTION_WORDS = new Set([
  'build',
  'building',
  'make',
  'making',
  'create',
  'creating',
  'write',
  'writing',
  'design',
  'designing',
  'develop',
  'developing',
  'start',
  'starting',
  'set',
  'setup',
  'prototype',
  'code',
  'draft',
  'research',
  'investigate',
  'explore',
]);

const LEADING_FILLER = new Set([
  'a',
  'an',
  'the',
  'my',
  'our',
  'me',
  'us',
  'some',
  'new',
  'up',
  'out',
  'to',
]);

const NAME_STOPS = new Set([
  'that',
  'which',
  'who',
  'where',
  'when',
  'for',
  'with',
  'using',
  'in',
  'on',
  'by',
  'so',
  'because',
  'and',
  'but',
  'or',
  'to',
  'from',
  'like',
  'about',
  'of',
  'as',
  'than',
]);

export const NAME_MAX_WORDS = 4;

const sentenceCase = (text: string): string =>
  text === '' ? '' : text.charAt(0).toUpperCase() + text.slice(1);

export function deriveProjectName(sentence: string): string {
  const cleaned = sentence
    .replace(/[\r\n]+/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .trim()
    .replace(LEAD_IN, '');
  // only the first clause counts: up to the first sentence mark
  const clause = cleaned.split(/[.,;:!?()\n—–]| - /)[0] ?? '';
  const words = clause.split(/\s+/).filter((w) => w !== '');
  let at = 0;
  // drop the verb ("build", "make"...) and the small words after it
  while (at < words.length && ACTION_WORDS.has(words[at]!.toLowerCase())) at++;
  while (at < words.length && LEADING_FILLER.has(words[at]!.toLowerCase())) at++;
  const taken: string[] = [];
  for (; at < words.length && taken.length < NAME_MAX_WORDS; at++) {
    const word = words[at]!;
    if (taken.length > 0 && NAME_STOPS.has(word.toLowerCase())) break;
    taken.push(word.replace(/^["'`“”‘’(]+|["'`“”‘’)]+$/g, ''));
  }
  let name = taken.filter((w) => w !== '').join(' ');
  if (name === '') {
    // nothing meaningful left: the first words as typed
    name = clause.split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
  }
  name = sentenceCase(name.replace(/\s+/g, ' ').trim());
  if (name.length > MAX_ROOM_NAME) name = name.slice(0, MAX_ROOM_NAME).replace(/\s+\S*$/, '');
  return name === '' ? 'New project' : name;
}

export const folderForName = (name: string): string => projectSlug(name);

export function uniqueProjectName(base: string, taken: (slug: string) => boolean): string {
  if (!taken(projectSlug(base))) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base} ${n}`;
    if (!taken(projectSlug(candidate))) return candidate;
  }
  return `${base} 99`;
}

type TemplateRule = {
  id: Exclude<ProjectTemplateId, 'blank'>;
  // Whole words (or phrases) and the weight each is worth.
  words: readonly (readonly [string, number])[];
};

const TEMPLATE_RULES: readonly TemplateRule[] = [
  {
    id: 'web',
    words: [
      ['web', 3],
      ['website', 3],
      ['webapp', 3],
      ['site', 2],
      ['landing', 3],
      ['page', 1],
      ['frontend', 3],
      ['front-end', 3],
      ['backend', 2],
      ['react', 3],
      ['vue', 3],
      ['svelte', 3],
      ['next.js', 3],
      ['nextjs', 3],
      ['html', 3],
      ['css', 2],
      ['dashboard', 2],
      ['saas', 3],
      ['browser', 2],
      ['api', 2],
      ['server', 2],
      ['app', 2],
      ['application', 2],
      ['portfolio', 3],
      ['store', 1],
      ['shop', 1],
      ['pwa', 3],
      ['mobile', 1],
      ['game', 1],
    ],
  },
  {
    id: 'script',
    words: [
      ['script', 4],
      ['scripts', 4],
      ['cli', 4],
      ['command-line', 4],
      ['command line', 4],
      ['terminal', 2],
      ['tool', 2],
      ['utility', 2],
      ['automate', 4],
      ['automation', 3],
      ['scrape', 4],
      ['scraper', 4],
      ['bot', 3],
      ['parser', 3],
      ['convert', 2],
      ['converter', 2],
      ['rename', 2],
      ['batch', 2],
      ['cron', 4],
      ['bash', 4],
      ['powershell', 4],
      ['python', 3],
      ['one-off', 2],
      ['library', 1],
      ['package', 1],
    ],
  },
  {
    id: 'writing',
    words: [
      ['write', 3],
      ['writing', 3],
      ['essay', 4],
      ['blog', 4],
      ['article', 4],
      ['story', 4],
      ['stories', 4],
      ['novel', 4],
      ['book', 3],
      ['chapter', 3],
      ['post', 2],
      ['newsletter', 4],
      ['speech', 4],
      ['letter', 3],
      ['docs', 2],
      ['documentation', 3],
      ['report', 2],
      ['draft', 2],
      ['poem', 4],
      ['screenplay', 4],
      ['outline', 2],
      ['copy', 2],
      ['proposal', 3],
      ['thesis', 3],
    ],
  },
  {
    id: 'research',
    words: [
      ['research', 4],
      ['investigate', 4],
      ['compare', 3],
      ['comparison', 3],
      ['analyze', 3],
      ['analyse', 3],
      ['analysis', 3],
      ['survey', 3],
      ['study', 3],
      ['literature', 4],
      ['find out', 4],
      ['look into', 4],
      ['competitors', 3],
      ['market', 2],
      ['sources', 2],
      ['papers', 3],
      ['explore', 2],
      ['learn about', 3],
      ['summarize', 2],
      ['summarise', 2],
    ],
  },
];

const START_VERBS: Record<TemplateRule['id'], readonly string[]> = {
  web: [],
  script: ['automate', 'scrape'],
  writing: ['write', 'draft'],
  research: [
    'research',
    'investigate',
    'compare',
    'analyze',
    'analyse',
    'explore',
    'summarize',
    'summarise',
  ],
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function guessTemplate(sentence: string): ProjectTemplateId {
  const text = ` ${sentence.toLowerCase().replace(/[\r\n]+/g, ' ')} `;
  const first = sentence.trim().replace(LEAD_IN, '').split(/\s+/)[0]?.toLowerCase() ?? '';
  let best: ProjectTemplateId = 'blank';
  let bestScore = 0;
  for (const rule of TEMPLATE_RULES) {
    // the sentence opens with this kind of work ("Research ...", "Write ..."): that says more than
    // a word further on
    let score = START_VERBS[rule.id].includes(first) ? 4 : 0;
    for (const [word, weight] of rule.words) {
      const pattern = new RegExp(
        `(?<![\\p{L}\\p{N}-])${escapeRegExp(word)}s?(?![\\p{L}\\p{N}-])`,
        'u',
      );
      if (pattern.test(text)) score += weight;
    }
    if (score > bestScore) {
      best = rule.id;
      bestScore = score;
    }
  }
  return best;
}

export const ONE_BOX_MAX = 600;

// The sentence the sheet and the first message use: trimmed, and null when there is nothing to
// build from.
export function cleanSentence(raw: string): string | null {
  const text = raw.replace(/\r\n?/g, '\n').trim();
  if (text === '') return null;
  return text.length > ONE_BOX_MAX ? text.slice(0, ONE_BOX_MAX) : text;
}

export type RecentStatus = 'needs_you' | 'error' | 'working' | 'done' | 'idle';

export interface RecentRoom {
  room: Room;
  task: string;
  status: RecentStatus;
  agentName: string;
  agentId: string | null;
  agents: number;
  lastActive: number;
}

// How many rooms the start screen lists.
export const RECENT_ROOMS = 5;

const lastTs = (agent: Pick<AgentState, 'messages'>): number => agent.messages?.at(-1)?.ts ?? 0;

const STATUS_RANK: Record<RecentStatus, number> = {
  needs_you: 0,
  error: 1,
  working: 2,
  done: 3,
  idle: 4,
};

export function recentRooms(
  rooms: readonly Room[],
  agents: readonly AgentState[],
  limit = RECENT_ROOMS,
): RecentRoom[] {
  const out: RecentRoom[] = [];
  for (const room of rooms) {
    if (room.template === 'scratch') continue;
    const here = agents.filter((a) => !isExternalAgent(a) && a.config.roomId === room.id);
    let lead: AgentState | null = null;
    for (const agent of here) {
      if (lead === null || lastTs(agent) > lastTs(lead)) lead = agent;
    }
    let status: RecentStatus = 'idle';
    for (const agent of here) {
      const attention = attentionOf(agent);
      const next: RecentStatus =
        attention === 'approval'
          ? 'needs_you'
          : attention === 'error'
            ? 'error'
            : isWorkingVisual(agent.visual) || agent.busy
              ? 'working'
              : agent.visual === 'done'
                ? 'done'
                : 'idle';
      if (STATUS_RANK[next] < STATUS_RANK[status]) status = next;
    }
    const task = (lead?.taskTitle ?? '').trim();
    out.push({
      room,
      task,
      status,
      agentName: lead?.config.name ?? '',
      agentId: lead?.config.id ?? null,
      agents: here.length,
      lastActive: Math.max(room.createdAt, ...here.map(lastTs)),
    });
  }
  out.sort((a, b) => b.lastActive - a.lastActive || a.room.sort - b.room.sort);
  return out.slice(0, limit);
}

const STATUS_TEXT: Record<RecentStatus, string> = {
  needs_you: 'Waiting for you',
  error: 'Hit an error',
  working: 'Working',
  done: 'Done',
  idle: 'Idle',
};

export const recentStatusText = (status: RecentStatus): string => STATUS_TEXT[status];

export class FirstMessage {
  private pending: { agentId: string; text: string } | null;

  constructor(agentId: string, text: string) {
    const clean = cleanSentence(text);
    this.pending = clean === null ? null : { agentId, text: clean };
  }

  take(): { agentId: string; text: string } | null {
    const message = this.pending;
    this.pending = null;
    return message;
  }

  get waiting(): boolean {
    return this.pending !== null;
  }
}
