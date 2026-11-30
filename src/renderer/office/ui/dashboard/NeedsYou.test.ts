import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PendingApproval } from '@shared/agent';
import type { NeedsItem } from '@shared/dashboard';
import { NeedsYou } from './NeedsYou';

// the face and the clock beside a row read live stores: not what these tests are about
vi.mock('../AgentSticker', () => ({ AgentSticker: () => null }));
vi.mock('./Elapsed', () => ({ Elapsed: () => null }));

const row = (extra: Partial<PendingApproval>): string => {
  const approval: PendingApproval = {
    requestId: 'r1',
    toolUseId: 'u1',
    tool: 'Bash',
    kind: 'command',
    target: 'npm test',
    workspace: '/ws',
    alwaysAllowKey: null,
    ts: 1,
    ...extra,
  };
  const item: NeedsItem = {
    id: 'approval:r1',
    kind: 'approval',
    agentId: 'a1',
    name: 'Mika',
    color: '#fff',
    terminal: false,
    roomName: 'ws',
    since: 1,
    summary: 'Run npm test',
    tool: approval.tool,
    target: approval.target,
    approval,
  };
  return renderToStaticMarkup(
    createElement(NeedsYou, { items: [item], allQuiet: false, onOpenChat: () => undefined }),
  );
};

describe('a "Needs you" row', () => {
  it('a short command keeps Allow', () => {
    const html = row({});
    expect(html).not.toContain('data-review');
    expect(html).not.toContain('>Review</button>');
    expect(html).toContain('>Deny</button>');
  });

  it('a command that had to be cut offers Review and says why', () => {
    const html = row({ target: `npm test && ${'x'.repeat(100)} && rm -rf build` });
    expect(html).toContain('data-review="true"');
    expect(html).toContain('>Review</button>');
    expect(html).toContain('Too long to show here.');
  });

  it('shows what an edit changes in the row', () => {
    const html = row({
      tool: 'Edit',
      kind: 'edit',
      target: '/ws/a.ts',
      detail: 'Replace\nold text\n\nwith\nnew text',
    });
    expect(html).toContain('new text');
    // (not `dash-detail`: that is the four-column block of an open agent row, AgentDetail.tsx)
    expect(html).toContain('class="dash-need-detail"');
    expect(html).not.toContain('data-review');
  });
});
