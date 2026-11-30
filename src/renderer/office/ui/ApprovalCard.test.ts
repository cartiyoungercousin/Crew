import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PendingApproval } from '@shared/agent';
import { ApprovalCard } from './ApprovalCard';

const approval = (extra: Partial<PendingApproval>): PendingApproval => ({
  requestId: 'r1',
  toolUseId: 'u1',
  tool: 'Bash',
  kind: 'command',
  target: 'npm test',
  workspace: '/ws',
  alwaysAllowKey: null,
  ts: 1,
  ...extra,
});

const card = (extra: Partial<PendingApproval>) =>
  renderToStaticMarkup(
    createElement(ApprovalCard, { agentId: 'a1', agentName: 'Mika', approval: approval(extra) }),
  );

describe("the chat's card shows what will run", () => {
  it('shows the text of an edit under its path', () => {
    const html = card({
      tool: 'Edit',
      kind: 'edit',
      target: 'src/a.ts',
      detail: 'Replace\nconst a = 1;\n\nwith\nconst a = 2;',
    });
    expect(html).toContain('src/a.ts');
    expect(html).toContain('What it will do');
    expect(html).toContain('const a = 2;');
  });

  it('shows the input of an MCP tool instead of an empty block', () => {
    const html = card({
      tool: 'mcp__tracker__create_issue',
      kind: 'other',
      target: '',
      detail: '{ "title": "Fix the login" }',
    });
    expect(html).toContain('tracker: create issue');
    expect(html).toContain('Fix the login');
    expect(html).not.toContain('class="approval-target"');
  });

  it('a request without detail (a command, an older request) is as before', () => {
    const html = card({});
    expect(html).toContain('npm test');
    expect(html).not.toContain('What it will do');
    expect(html).not.toMatch(/disabled=""/); // one click: nothing is on hold
  });
});
