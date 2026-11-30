import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const out = (o) => writeSync(1, JSON.stringify(o) + '\n');

if (args.includes('--version')) {
  console.log('2.1.325 (Claude Code)');
  process.exit(0);
}
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }));
  process.exit(0);
}

const prompt = readFileSync(0, 'utf8');
const cwd = process.cwd();
const sessionId = after('--resume') ?? randomUUID();
const model = (() => {
  const m = after('--model');
  if (!m) return 'claude-sonnet-5-5';
  if (/^claude-/.test(m)) return m;
  return (
    { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' }[m] ??
    'claude-sonnet-5-5'
  );
})();
const wordMs = Number(process.env.MOCK_WORD_MS ?? '28');
const loopMs = Number(process.env.MOCK_LOOP_MS ?? String(20 * 60_000));
const fixtures = process.env.MOCK_CLAUDE_LANDING_FIXTURES ?? '';
const winPath = (p) => join(cwd, ...p.split('/'));

let hookEntry = null;
try {
  const settings = JSON.parse(readFileSync(after('--settings'), 'utf8'));
  hookEntry = settings.hooks?.PreToolUse?.[0]?.hooks?.[0] ?? null;
} catch {
  // no hook settings: the tools just run
}

let usageIn = 4200;
let usageOut = 380;
out({
  type: 'system',
  subtype: 'init',
  session_id: sessionId,
  cwd,
  tools: ['Read', 'Edit', 'Bash', 'Write', 'Task', 'TodoWrite'],
  model,
  permissionMode: 'default',
});

const uid = () => `toolu_${randomUUID().slice(0, 10)}`;
let msgCounter = 0;

// A message that streams `text` word by word, then the complete assistant message.
function say(text) {
  const id = `msg_${++msgCounter}_${randomUUID().slice(0, 6)}`;
  const ev = (event) =>
    out({
      type: 'stream_event',
      parent_tool_use_id: null,
      session_id: sessionId,
      uuid: randomUUID(),
      event,
    });
  ev({
    type: 'message_start',
    message: {
      model,
      id,
      type: 'message',
      role: 'assistant',
      content: [],
      usage: { input_tokens: usageIn, output_tokens: 0 },
    },
  });
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  for (const word of text.split(/(?<=\s)/)) {
    sleepSync(wordMs);
    ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } });
  }
  ev({ type: 'content_block_stop', index: 0 });
  ev({
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { input_tokens: usageIn, output_tokens: usageOut },
  });
  ev({ type: 'message_stop' });
  out({
    type: 'assistant',
    parent_tool_use_id: null,
    session_id: sessionId,
    message: {
      id,
      type: 'message',
      role: 'assistant',
      model,
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: usageIn, output_tokens: usageOut },
    },
  });
  usageIn += 900;
  usageOut += Math.ceil(text.length / 4);
}

// starts a message with no text yet: the character shows "thinking" for `ms`.
function think(ms) {
  const id = `msg_${++msgCounter}_${randomUUID().slice(0, 6)}`;
  out({
    type: 'stream_event',
    parent_tool_use_id: null,
    session_id: sessionId,
    uuid: randomUUID(),
    event: {
      type: 'message_start',
      message: {
        model,
        id,
        type: 'message',
        role: 'assistant',
        content: [],
        usage: { input_tokens: usageIn, output_tokens: 0 },
      },
    },
  });
  sleepSync(ms);
}

function runHook(name, input, id) {
  if (!hookEntry) return null;
  const hook = spawnSync(hookEntry.command, hookEntry.args ?? [], {
    input: JSON.stringify({
      session_id: sessionId,
      hook_event_name: 'PreToolUse',
      tool_name: name,
      tool_use_id: id,
      tool_input: input,
    }),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
  });
  try {
    const decision = (hook.stdout ?? '').trim()
      ? JSON.parse(hook.stdout.trim()).hookSpecificOutput
      : null;
    if (decision?.permissionDecision === 'deny')
      return decision.permissionDecisionReason ?? 'denied';
  } catch {
    // not JSON: allowed
  }
  return null;
}

function tool(name, input, { out: result = 'ok', file = null, ms = 500, parent = null } = {}) {
  const id = uid();
  out({
    type: 'assistant',
    parent_tool_use_id: parent,
    session_id: sessionId,
    message: {
      id: `msg_${id}`,
      type: 'message',
      role: 'assistant',
      model,
      content: [{ type: 'tool_use', id, name, input }],
      stop_reason: 'tool_use',
      usage: { input_tokens: usageIn, output_tokens: usageOut },
    },
  });
  const denied = runHook(name, input, id);
  if (denied === null && file && fixtures) {
    const to = winPath(file.path);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(fixtures, file.from), to);
  }
  sleepSync(ms);
  out({
    type: 'user',
    parent_tool_use_id: parent,
    session_id: sessionId,
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: id,
          is_error: denied !== null,
          content: denied !== null ? `PreToolUse:${name} hook error: ${denied}` : result,
        },
      ],
    },
  });
  return denied === null;
}

const todo = (items) =>
  tool(
    'TodoWrite',
    {
      todos: items.map(([content, status, activeForm]) => ({
        content,
        status,
        activeForm: activeForm ?? content,
      })),
    },
    { ms: 150 },
  );

function task(description, ms) {
  const id = uid();
  out({
    type: 'assistant',
    parent_tool_use_id: null,
    session_id: sessionId,
    message: {
      id: `msg_${id}`,
      type: 'message',
      role: 'assistant',
      model,
      content: [
        {
          type: 'tool_use',
          id,
          name: 'Task',
          input: { description, subagent_type: 'general-purpose', prompt: description },
        },
      ],
      stop_reason: 'tool_use',
      usage: { input_tokens: usageIn, output_tokens: usageOut },
    },
  });
  runHook('Task', { description, subagent_type: 'general-purpose', prompt: description }, id);
  return {
    id,
    end: () => {
      out({
        type: 'user',
        parent_tool_use_id: null,
        session_id: sessionId,
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: id, is_error: false, content: 'done' }],
        },
      });
    },
    ms,
  };
}

const read = (path, ms = 700) => tool('Read', { file_path: winPath(path) }, { ms });
const edit = (path, ms = 900) =>
  tool('Edit', { file_path: winPath(path), old_string: 'a', new_string: 'b' }, { ms });
const bash = (command, result, ms = 1600) =>
  tool('Bash', { command, description: command }, { out: result, ms });
const grep = (pattern, ms = 600) => tool('Grep', { pattern, path: cwd }, { ms });

const PASS =
  '> storefront@1.4.0 test\n> vitest run\n\n ✓ src/cart/total.test.ts (6)\n ✓ src/checkout/CheckoutPage.test.tsx (4)\n\n Test Files  2 passed (2)\n      Tests  10 passed (10)\n';

const TURNS = [
  {
    // done, for the chat panel's history
    match: 'cart total',
    run() {
      todo([
        ['Find where the total is computed', 'completed'],
        ['Fix the rounding', 'completed'],
        ['Add a test', 'completed'],
      ]);
      think(900);
      read('src/cart/total.ts');
      grep('toFixed');
      say(
        'Found it. total.ts rounds every line item on its own, then adds the rounded values, so a cart of three items at $3.335 ends up one cent high.',
      );
      edit('src/cart/total.ts');
      read('src/cart/total.test.ts', 400);
      edit('src/cart/total.test.ts');
      bash('npm test -- total', PASS);
      say(
        'Fixed. The total is now rounded once, after the lines are added, instead of once per line. I also added a regression test with the three-item cart from your report. All 10 tests pass.',
      );
    },
  },
  {
    // the chat panel's live turn (and Maya on the board)
    match: 'checkout page',
    loop: true,
    run() {
      todo([
        ['Read the cart components', 'completed'],
        ['Build the checkout layout', 'in_progress', 'Building the checkout layout'],
        ['Wire up the payment form', 'pending'],
        ['Write the tests', 'pending'],
      ]);
      think(1100);
      read('src/cart/CartSummary.tsx');
      say(
        "Good call. I'll build the page around the existing CartSummary so the totals live in one place, then add the payment form below it. ",
      );
      edit('src/checkout/CheckoutPage.tsx');
    },
    cycle() {
      think(1800);
      read('src/checkout/PaymentForm.tsx');
      edit('src/checkout/PaymentForm.tsx');
      think(1400);
      bash('npm test -- checkout', PASS, 2600);
      grep('useCheckout');
      edit('src/checkout/checkout.css');
    },
  },
  {
    // done: a short explanation (Mei, the chat panel's history)
    match: 'how the webhook retries work',
    run() {
      think(700);
      read('src/payments/webhook.ts');
      say(
        'A failed delivery is retried up to five times. The wait doubles each time (1s, 2s, 4s, 8s, 16s), and the event id is stored first, so a retry can never charge a customer twice.',
      );
    },
  },
  {
    match: 'webhook',
    loop: true,
    run() {
      todo([
        ['Read the webhook handler', 'completed'],
        ['Add retries with backoff', 'in_progress', 'Adding retries with backoff'],
        ['Cover it with tests', 'pending'],
      ]);
      think(1000);
      read('src/payments/webhook.ts');
      say(
        'The handler gives up after one failure. I will retry up to five times with exponential backoff and keep the event id so a retry can never charge twice.',
      );
    },
    cycle() {
      think(1500);
      edit('src/payments/webhook.ts');
      read('src/payments/events.ts');
      bash('npm test -- webhook', PASS, 2400);
      think(1200);
      edit('src/payments/retry.ts');
    },
  },
  {
    // waits for the user: a risky command
    match: 'refund migration',
    run() {
      think(900);
      read('db/migrations/0041_orders.sql');
      grep('refund');
      say(
        'I will add a refund_reason column and backfill it from the existing notes. Running the migration needs your OK.',
      );
      bash('npm run migrate -- --to 0042', 'applied 0042_add_refund_reason', 1200);
      say('Migration 0042 applied. The orders table now has refund_reason.');
    },
  },
  {
    // waits for the user: an edit
    match: 'flaky e2e',
    run() {
      think(900);
      read('e2e/checkout.spec.ts');
      grep('waitForTimeout');
      say(
        'The flake is a fixed 500 ms wait before the confirm button. I will wait for the button itself instead.',
      );
      edit('e2e/checkout.spec.ts');
      say('Done. The spec waits for the confirm button now, and it passed ten runs in a row.');
    },
  },
  {
    // helpers (subagents)
    match: 'survey the old checkout',
    loop: true,
    run() {
      todo([
        ['Survey the old checkout flow', 'in_progress', 'Surveying the old checkout flow'],
        ['Audit the dependencies', 'in_progress', 'Auditing the dependencies'],
        ['Write up the findings', 'pending'],
      ]);
      think(900);
      say('This is two independent jobs, so I will hand them to helpers and merge what they find.');
      const a = task('Survey the old checkout flow', 0);
      sleepSync(900);
      const b = task('Audit the dependencies', 0);
      sleepSync(Math.min(loopMs, 15 * 60_000));
      a.end();
      b.end();
    },
    cycle() {
      think(2000);
    },
  },
  {
    // a review, for the idle chat panel (the one that shows the composer's chips)
    match: 'review the cart fix',
    run() {
      think(800);
      read('src/cart/total.ts', 500);
      read('src/cart/total.test.ts', 500);
      grep('Math.round', 400);
      say(
        'Reviewed the cart fix. It is correct, and I would merge it. Three small notes:\n\n1. The new test covers the three-item cart, but not a cart with a coupon. Worth one more case.\n2. Math.round on negative amounts rounds toward zero. Refunds go through this code too, so please check them.\n3. The comment above the loop still says each line is rounded. It no longer is.\n\nNothing blocks the merge.',
      );
    },
  },
  {
    match: 'funnel report',
    run() {
      think(700);
      read('src/analytics/funnel.ts', 300);
      tool(
        'Write',
        { file_path: winPath('reports/q3-checkout-funnel.md'), content: '' },
        { file: { path: 'reports/q3-checkout-funnel.md', from: 'q3-checkout-funnel.md' }, ms: 600 },
      );
      tool(
        'Write',
        { file_path: winPath('output/refund-rates.csv'), content: '' },
        { file: { path: 'output/refund-rates.csv', from: 'refund-rates.csv' }, ms: 400 },
      );
      say('I wrote the funnel report and the refund table.');
    },
  },
  {
    match: 'funnel chart',
    run() {
      think(700);
      tool(
        'Write',
        { file_path: winPath('output/checkout-funnel.png'), content: '' },
        { file: { path: 'output/checkout-funnel.png', from: 'checkout-funnel.png' }, ms: 600 },
      );
      tool(
        'Write',
        { file_path: winPath('reports/dependency-audit.html'), content: '' },
        { file: { path: 'reports/dependency-audit.html', from: 'dependency-audit.html' }, ms: 400 },
      );
      say('The funnel chart and the dependency audit are ready.');
    },
  },
  {
    match: 'redesign plan',
    run() {
      think(700);
      tool(
        'Write',
        { file_path: winPath('reports/checkout-redesign-plan.pdf'), content: '' },
        {
          file: { path: 'reports/checkout-redesign-plan.pdf', from: 'checkout-redesign-plan.pdf' },
          ms: 600,
        },
      );
      tool(
        'Write',
        { file_path: winPath('output/checkout-walkthrough.webm'), content: '' },
        {
          file: { path: 'output/checkout-walkthrough.webm', from: 'checkout-walkthrough.webm' },
          ms: 500,
        },
      );
      say('The redesign plan and a short walkthrough video are saved.');
    },
  },
  {
    match: 'standup',
    run() {
      think(700);
      tool(
        'Write',
        { file_path: winPath('output/standup-summary.wav'), content: '' },
        { file: { path: 'output/standup-summary.wav', from: 'standup-summary.wav' }, ms: 500 },
      );
      say('Recorded the standup summary.');
    },
  },
  {
    match: '',
    run() {
      think(800);
      read('README.md', 400);
      say('Looking into that now.');
    },
  },
];

const text = prompt.toLowerCase();
const turn = TURNS.find((t) => text.includes(t.match.toLowerCase())) ?? TURNS[TURNS.length - 1];
let ok = true;
try {
  turn.run();
  if (turn.loop && turn.cycle) {
    const t0 = Date.now();
    while (Date.now() - t0 < loopMs) turn.cycle();
  }
} catch (error) {
  ok = false;
  process.stderr.write(String(error) + '\n');
}
out({
  type: 'result',
  subtype: ok ? 'success' : 'error_during_execution',
  is_error: !ok,
  duration_ms: 4000,
  stop_reason: 'end_turn',
  result: 'done',
  session_id: sessionId,
  total_cost_usd: 0,
  usage: { input_tokens: usageIn, output_tokens: usageOut },
  permission_denials: [],
});
process.exit(0);
