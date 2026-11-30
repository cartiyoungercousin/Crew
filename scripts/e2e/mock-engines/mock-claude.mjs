import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const log = (o) => appendFileSync(process.env.MOCK_CLAUDE_LOG, JSON.stringify(o) + '\n');
const out = (o) => writeSync(1, JSON.stringify(o) + '\n');
const after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

if (args[0] === '--version') {
  console.log('2.1.325 (Claude Code)');
  process.exit(0);
}
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }));
  process.exit(0);
}

const prompt = readFileSync(0, 'utf8');
const resume = after('--resume');
const fork = args.includes('--fork-session');
const sessionId = fork ? `forked-${randomUUID()}` : (resume ?? randomUUID());
// the real CLI puts the id of the session it RESUMED... in hook inputs it is the session id
const hookSession = sessionId;
log({
  event: 'start',
  args,
  resume,
  fork,
  sessionId,
  agent: process.env.CREW_AGENT_ID,
  turn: process.env.CREW_TURN_ID,
  prompt: prompt.slice(0, 80),
});

out({
  type: 'system',
  subtype: 'init',
  session_id: sessionId,
  cwd: process.cwd(),
  tools: ['Read', 'Write'],
  model: 'mock',
});

const settings = JSON.parse(readFileSync(after('--settings'), 'utf8'));
const entry = settings.hooks.PreToolUse[0].hooks[0];

function tool(name, input) {
  const id = `toolu_${randomUUID().slice(0, 8)}`;
  out({
    type: 'assistant',
    session_id: sessionId,
    message: {
      id: `msg_${id}`,
      role: 'assistant',
      content: [{ type: 'tool_use', id, name, input }],
    },
  });
  const wrong = /WRONG|STRAY/.test(prompt);
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  if (wrong) {
    env.CREW_AGENT_ID = 'not-this-agent';
    env.CREW_TURN_ID = 'not-this-turn';
  }
  const hook = spawnSync(entry.command, entry.args ?? [], {
    input: JSON.stringify({
      session_id: /STRAY/.test(prompt) ? 'a-session-crew-does-not-run' : hookSession,
      hook_event_name: 'PreToolUse',
      tool_name: name,
      tool_use_id: id,
      tool_input: input,
    }),
    env,
    encoding: 'utf8',
  });
  const printed = (hook.stdout ?? '').trim();
  let denied = null;
  try {
    const decision = printed ? JSON.parse(printed).hookSpecificOutput : null;
    if (decision?.permissionDecision === 'deny') denied = decision.permissionDecisionReason;
  } catch {
    // not JSON
  }
  log({ event: 'hook', tool: name, exit: hook.status, printed, denied });
  out({
    type: 'user',
    session_id: sessionId,
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: id,
          is_error: denied !== null,
          content: denied !== null ? `PreToolUse:${name} hook error: ${denied}` : 'ok',
        },
      ],
    },
  });
}

tool('Read', { file_path: `${process.cwd()}\\cart.ts` });
if (/WRITE/.test(prompt)) tool('Write', { file_path: `${process.cwd()}\\notes.md`, content: 'hi' });

out({
  type: 'assistant',
  session_id: sessionId,
  message: { id: 'msg_end', role: 'assistant', content: [{ type: 'text', text: 'Carried on.' }] },
});
out({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'Carried on.',
  session_id: sessionId,
  usage: { input_tokens: 1, output_tokens: 2 },
  permission_denials: [],
});
log({ event: 'end' });
