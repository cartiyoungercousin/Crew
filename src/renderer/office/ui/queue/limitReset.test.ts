// "Continue when the limit resets" in the windows

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AgentConfig, AgentState, UsageLimitInfo } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import { LIMIT_RESET_MARGIN_MS } from '@shared/queue/model';
import { DEFAULT_OPTIONS, type AgentQueueView } from '@shared/queue/types';
import { AgentContextMenu } from '../AgentContextMenu';
import { LimitContinueButton, LimitContinueChoices, QueueOptions } from './QueueOptions';

const stores = vi.hoisted(() => ({
  agents: [] as unknown[],
  queue: null as unknown,
}));
vi.mock('../../../shared/useAgents', () => ({ useAgents: () => stores.agents }));
vi.mock('../../../shared/useAppState', () => ({ useAppState: () => null }));
vi.mock('../../../shared/queueStore', () => ({ useAgentQueue: () => stores.queue }));
vi.mock('./queueActions', () => ({ continueWhenLimitResets: vi.fn(async () => null) }));

const MIN = 60_000;

function agent(
  id: string,
  limit: Omit<UsageLimitInfo, 'turnId' | 'ts'> | null,
  adapter: AgentConfig['adapter'] = 'claude-cli',
): AgentState {
  const config: AgentConfig = {
    id,
    name: `Agent ${id}`,
    role: 'Builder',
    color: '#4f8cff',
    voice: null,
    voiceMuted: false,
    workspacePath: 'C:\\Projects\\acme',
    model: null,
    adapter,
    permissionProfile: 'ask',
  };
  return {
    ...createAgentState(config),
    limit: limit === null ? null : { ...limit, turnId: 't1', ts: 0 },
  };
}

function menu(a: AgentState): string {
  stores.agents = [a];
  return renderToStaticMarkup(
    createElement(AgentContextMenu, {
      target: { agentId: a.config.id, x: 0, y: 0 },
      onOpenChat: () => undefined,
      onClose: () => undefined,
    }),
  );
}

describe('the character’s menu', () => {
  it('offers it for an agent the tool refused, with the reset time it gave', () => {
    stores.queue = null;
    const html = menu(agent('a1', { status: 'rejected', resetsAt: Date.now() + 2 * 3600_000 }));
    expect(html).toContain('data-testid="limit-continue"');
    expect(html).toMatch(/Continue when the limit resets \(/);
    expect(html).toContain('role="menuitem"');
    expect(html).toMatch(/The tool says it resets at/);
  });

  it('not without a reset time, after it passed, for a warning, or for a terminal session', () => {
    stores.queue = null;
    const soon = Date.now() + 3600_000;
    for (const a of [
      agent('a1', null),
      agent('a1', { status: 'rejected' }),
      agent('a1', { status: 'rejected', resetsAt: Date.now() - MIN }),
      agent('a1', { status: 'warning', resetsAt: soon }),
      agent('a1', { status: 'rejected', resetsAt: soon }, 'external'),
    ]) {
      expect(menu(a)).not.toContain('limit-continue');
    }
  });

  it('once it is in the line it says so (and is marked off), instead of offering a second one', () => {
    const resetsAt = Date.now() + 3600_000;
    stores.queue = {
      agentId: 'a1',
      items: [
        {
          status: 'scheduled',
          conditions: {
            ...DEFAULT_OPTIONS.conditions,
            notBefore: resetsAt + LIMIT_RESET_MARGIN_MS,
          },
        },
      ],
    } as unknown as AgentQueueView;
    const html = menu(agent('a1', { status: 'rejected', resetsAt }));
    expect(html).toMatch(/Continues after the limit resets/);
    expect(html).toContain('aria-disabled="true"');
    stores.queue = null;
  });
});

describe('the Dashboard’s Usage window and the options chip', () => {
  it('one button per limited agent, each its own (never one for all)', () => {
    stores.queue = null;
    const later = Date.now() + 3600_000;
    stores.agents = [
      agent('a1', { status: 'rejected', resetsAt: later }),
      agent('a2', { status: 'rejected', resetsAt: later }),
      agent('a3', null),
      agent('a4', { status: 'rejected', resetsAt: later }, 'external'),
    ];
    const html = renderToStaticMarkup(createElement(LimitContinueChoices, { now: Date.now() }));
    expect(html.match(/data-testid="limit-continue"/g)).toHaveLength(2);
    expect(html).toContain('Agent a1');
    expect(html).toContain('Agent a2');
    expect(html).not.toContain('Agent a4');
    stores.agents = [agent('a3', null)];
    expect(renderToStaticMarkup(createElement(LimitContinueChoices, { now: Date.now() }))).toBe('');
  });

  it('the button draws nothing for an agent that is not limited', () => {
    expect(
      renderToStaticMarkup(
        createElement(LimitContinueButton, { agent: agent('a1', null), now: Date.now() }),
      ),
    ).toBe('');
  });

  it('the chip shows only while the agent’s reset time is ahead', () => {
    const draw = (a?: AgentState) =>
      renderToStaticMarkup(
        createElement(QueueOptions, {
          value: DEFAULT_OPTIONS,
          onChange: () => undefined,
          others: [],
          queueDefault: 'skip',
          ...(a ? { agent: a } : {}),
        }),
      );
    const limited = draw(agent('a1', { status: 'rejected', resetsAt: Date.now() + 3600_000 }));
    expect(limited).toContain('data-testid="queue-limit-chip"');
    expect(limited).toMatch(/When the limit resets \(/);
    expect(draw()).not.toContain('queue-limit-chip');
    expect(draw(agent('a1', { status: 'rejected', resetsAt: Date.now() - MIN }))).not.toContain(
      'queue-limit-chip',
    );
  });
});

const here = dirname(fileURLToPath(import.meta.url));
const ui = join(here, '..');
function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
const read = (path: string): string => strip(readFileSync(path, 'utf8'));

describe('where its one click goes', () => {
  it('continueWhenLimitResets goes through enqueueMessage (one ticket in main, like Queue) with the fixed words', () => {
    const actions = read(join(here, 'queueActions.ts'));
    expect(actions).toMatch(
      /export const continueWhenLimitResets = \(agentId: string, options: QueueItemOptions\) =>\s*enqueueMessage\(agentId, LIMIT_CONTINUE_TEXT, options\);/,
    );
  });

  it('it is called once, from the button’s click, and never from an effect or a timer', () => {
    const options = read(join(here, 'QueueOptions.tsx'));
    expect(options.match(/continueWhenLimitResets\(/g)).toHaveLength(1);
    const click = options.slice(options.indexOf('const click = async () => {'));
    expect(click.indexOf('continueWhenLimitResets(')).toBeLessThan(click.indexOf('};'));
    expect(options).toMatch(/onClick=\{\(\) => void click\(\)\}/);
    expect(options).not.toMatch(/useEffect|setTimeout|setInterval|requestAnimationFrame/);
  });

  it('the menu and the Usage window only render the queue’s button; neither touches the queue or window.crew.queue itself', () => {
    const menuSource = read(join(ui, 'AgentContextMenu.tsx'));
    expect(menuSource).toMatch(/import \{ LimitContinueButton \} from '\.\/queue\/QueueOptions';/);
    expect(menuSource).not.toMatch(/queueActions|window\.crew\.queue|enqueue/);
    const panel = read(join(ui, 'dashboard', 'modules', 'panels', 'WindowPanel.tsx'));
    expect(panel).toMatch(
      /import \{ LimitContinueChoices \} from '\.\.\/\.\.\/\.\.\/queue\/QueueOptions';/,
    );
    expect(panel.match(/<LimitContinueChoices now=\{now\} \/>/g)).toHaveLength(1);
    expect(panel).not.toMatch(/queueActions|window\.crew|enqueue|LimitContinueButton/);
  });
});
