import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const named = /gemini/i.test(process.argv[1] ?? '') ? 'gemini' : 'codex';
const [first, ...rest] = process.argv.slice(2);
const engine = first === 'codex' || first === 'gemini' ? first : named;
const args = first === 'codex' || first === 'gemini' ? rest : process.argv.slice(2);
const delay = Number(process.env.MOCK_ENGINE_DELAY_MS ?? '700');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// e2e only: a record of how the tool was started (MOCK_ENGINE_LOG = a file), so a check can see
// `resume <id>`
if (process.env.MOCK_ENGINE_LOG && !args.includes('--version') && args[0] !== 'login') {
  appendFileSync(process.env.MOCK_ENGINE_LOG, JSON.stringify({ engine, args }) + '\n');
}

if (args.includes('--version')) {
  console.log(engine === 'codex' ? 'codex-cli 0.130.0 (mock)' : '0.18.0 (mock)');
  process.exit(0);
}
if (engine === 'codex' && args[0] === 'login' && args[1] === 'status') {
  console.log('Logged in using ChatGPT');
  process.exit(0);
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const prompt = Buffer.concat(chunks).toString('utf8');
if (process.env.MOCK_ENGINE_PROMPT_LOG)
  appendFileSync(
    process.env.MOCK_ENGINE_PROMPT_LOG,
    JSON.stringify({ engine, args, prompt }) + '\n',
  );
const fixture =
  engine === 'codex'
    ? join(here, 'fixtures', 'codex-exec-turn.jsonl')
    : join(here, 'fixtures', 'gemini-stream-turn.jsonl');
const lines = readFileSync(fixture, 'utf8').split(/\r?\n/).filter(Boolean);
process.stderr.write(`[mock ${engine}] prompt ${prompt.length} chars, args ${args.join(' ')}\n`);
for (const line of lines) {
  await sleep(delay);
  process.stdout.write(line + '\n');
}
process.exit(0);
