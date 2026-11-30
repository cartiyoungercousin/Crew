// A stand-in for the Claude Code CLI, for the e2e check only

import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const delay = Number(process.env.MOCK_CLAUDE_DELAY_MS ?? '250');

if (args.includes('--version')) {
  console.log('2.1.325 (Claude Code, mock)');
  process.exit(0);
}
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }));
  process.exit(0);
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const prompt = Buffer.concat(chunks).toString('utf8');
if (process.env.MOCK_CLAUDE_LOG)
  appendFileSync(process.env.MOCK_CLAUDE_LOG, JSON.stringify({ args, prompt }) + '\n');

const sid = 'mock-claude-session';
const model = 'claude-haiku-5-5';
const emit = (o) =>
  process.stdout.write(JSON.stringify({ ...o, session_id: sid, uuid: randomUUID() }) + '\n');
const attached = [...prompt.matchAll(/^@(\S+)$/gm)].map((m) => m[1]);
const reply = attached.length
  ? `I can see ${attached.length} attached ${attached.length === 1 ? 'file' : 'files'}: ${attached.join(', ')}.`
  : 'Nothing attached. How can I help?';

emit({
  type: 'system',
  subtype: 'init',
  cwd: process.cwd(),
  tools: ['Read'],
  model,
  permissionMode: 'dontAsk',
});
emit({
  type: 'stream_event',
  parent_tool_use_id: null,
  event: {
    type: 'message_start',
    message: {
      model,
      id: 'msg_mock1',
      type: 'message',
      role: 'assistant',
      content: [],
      usage: { input_tokens: 1, output_tokens: 0 },
    },
  },
});
emit({
  type: 'stream_event',
  parent_tool_use_id: null,
  event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
});
for (const word of reply.split(/(?<= )/)) {
  await sleep(delay);
  emit({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } },
  });
}
emit({
  type: 'stream_event',
  parent_tool_use_id: null,
  event: { type: 'content_block_stop', index: 0 },
});
emit({
  type: 'stream_event',
  parent_tool_use_id: null,
  event: {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { input_tokens: 1, output_tokens: 12 },
  },
});
emit({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_stop' } });
emit({
  type: 'assistant',
  parent_tool_use_id: null,
  message: {
    id: 'msg_mock1',
    type: 'message',
    role: 'assistant',
    model,
    content: [{ type: 'text', text: reply }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: 12 },
  },
});
emit({
  type: 'result',
  subtype: 'success',
  is_error: false,
  duration_ms: 1200,
  stop_reason: 'end_turn',
  result: reply,
  total_cost_usd: 0,
  usage: { input_tokens: 1, output_tokens: 12 },
  permission_denials: [],
});
process.exit(0);
