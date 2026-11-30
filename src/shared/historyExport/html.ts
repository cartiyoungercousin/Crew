// The HTML report: ONE self-contained file.

import { compactTokens } from '../monitor';
import { formatSpan } from '../runGraph';
import { clockLabel, countOf, dateRange, dayKey, dayLabel, stamp } from './format';
import { DARK, LIGHT } from './palette';
import { FONT_STACK, drawSvg, layoutFlow } from './svg';
import { htmlText as h } from './text';
import type { ExportModel, Phase, TurnModel } from './types';

const FILE_LIST = 12;

function css(): string {
  const vars = (p: typeof LIGHT): string =>
    `--page:${p.page};--card:${p.card};--line:${p.line};--ink:${p.ink};--soft:${p.soft};--faint:${p.faint};--accent:${p.accent};` +
    (['ok', 'failed', 'approval', 'helper', 'neutral', 'prompt'] as const)
      .map((k) => `--${k}-bg:${p[k].fill};--${k}-edge:${p[k].stroke};--${k}-ink:${p[k].text};`)
      .join('');
  return `
:root{${vars(LIGHT)}color-scheme:light dark}
@media (prefers-color-scheme: dark){:root{${vars(DARK)}}}
*{box-sizing:border-box}
html{background:var(--page)}
body{margin:0;color:var(--ink);background:var(--page);font:400 15px/1.55 ${FONT_STACK};-webkit-font-smoothing:antialiased}
main{max-width:980px;margin:0 auto;padding:40px 24px 64px}
.eyebrow{margin:0 0 6px;color:var(--accent);font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
h1{margin:0;font-size:28px;line-height:1.2;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}
h2{margin:40px 0 14px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--soft)}
h3{margin:0;font-size:16px;font-weight:650}
.meta{margin:8px 0 0;color:var(--soft);font-size:14px}
.note{margin:16px 0 0;padding:10px 14px;border-left:3px solid var(--approval-edge);background:var(--approval-bg);color:var(--approval-ink);border-radius:6px;font-size:14px}
.totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin:28px 0 0}
.stat{padding:14px 16px;border:1px solid color-mix(in srgb,var(--line) 45%,transparent);border-radius:10px;background:var(--card)}
.stat b{display:block;font-size:22px;line-height:1.2;font-weight:700;font-variant-numeric:tabular-nums}
.stat span{display:block;margin-top:2px;color:var(--soft);font-size:12.5px}
.stat small{display:block;color:var(--faint);font-size:12px}
figure{margin:0;padding:16px;border:1px solid color-mix(in srgb,var(--line) 45%,transparent);border-radius:12px;background:var(--card);overflow-x:auto}
figure svg{display:block;max-width:100%;height:auto;margin:0 auto}
.day{margin:40px 0 14px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--soft)}
.turn{margin:0 0 16px;padding:18px 20px;border:1px solid color-mix(in srgb,var(--line) 45%,transparent);border-radius:12px;background:var(--card)}
.turn header{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.who{display:inline-flex;align-items:center;gap:8px;font-weight:650}
.dot{width:10px;height:10px;border-radius:50%;background:var(--faint);flex:none}
.time{color:var(--soft);font-size:14px;font-variant-numeric:tabular-nums}
.badge{margin-left:auto;padding:2px 10px;border-radius:999px;font-size:12.5px;font-weight:600;background:var(--neutral-bg);color:var(--neutral-ink);border:1px solid var(--neutral-edge)}
.badge[data-tone=ok]{background:var(--ok-bg);color:var(--ok-ink);border-color:var(--ok-edge)}
.badge[data-tone=failed]{background:var(--failed-bg);color:var(--failed-ink);border-color:var(--failed-edge)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:10px 16px;margin:14px 0 0}
dt{color:var(--soft);font-size:13px;font-weight:650;padding-top:1px}
dd{margin:0;min-width:0;overflow-wrap:anywhere}
ul{margin:0;padding:0;list-style:none}
li{position:relative;padding:1px 0 1px 18px}
li::before{content:"";position:absolute;left:3px;top:.62em;width:8px;height:8px;border-radius:50%;background:var(--ok-edge)}
li[data-tone=failed]::before{background:var(--failed-edge)}
li[data-tone=approval]::before{background:var(--approval-edge);border-radius:2px}
li[data-tone=helper]::before{background:var(--helper-edge)}
li[data-tone=neutral]::before{background:var(--faint)}
li ul{margin:2px 0 4px;border-left:1px dashed var(--line);margin-left:3px}
.detail{color:var(--soft);font-size:13.5px}
.ms{color:var(--faint);font-size:13px}
code{font:500 .88em ui-monospace,'JetBrains Mono',Consolas,'SFMono-Regular',monospace;padding:1px 6px;border-radius:5px;background:color-mix(in srgb,var(--line) 22%,transparent);overflow-wrap:anywhere}
.files code{display:inline-block;margin:0 4px 4px 0}
.ok{color:var(--ok-edge);font-weight:600}.bad{color:var(--failed-edge);font-weight:600}
.checks span{display:inline-block;margin-right:14px}
q{quotes:none}
.asked{margin:0;color:var(--ink)}
footer.end{margin-top:48px;padding-top:16px;border-top:1px solid color-mix(in srgb,var(--line) 45%,transparent);color:var(--soft);font-size:13px}
@media (max-width:560px){main{padding:24px 14px 48px}dl{grid-template-columns:1fr;gap:2px}dt{margin-top:8px}h1{font-size:23px}}
@media print{html,body{background:#fff}.turn,.stat,figure{break-inside:avoid}}
`.replace(/\n/g, '');
}

function phaseItem(p: Phase): string {
  const time =
    p.ms !== undefined && p.ms >= 5000 ? ` <span class="ms">${h(formatSpan(p.ms))}</span>` : '';
  const detail = p.detail ? ` <span class="detail">${h(p.detail)}</span>` : '';
  const kids =
    p.children && p.children.length > 0 ? `<ul>${p.children.map(phaseItem).join('')}</ul>` : '';
  return `<li data-tone="${p.tone}">${h(p.title)}${time}${detail}${kids}</li>`;
}

function files(list: readonly string[]): string {
  const shown = list
    .slice(0, FILE_LIST)
    .map((f) => `<code>${h(f)}</code>`)
    .join('');
  const more = list.length - FILE_LIST;
  return `${shown}${more > 0 ? ` <span class="detail">+${more} more</span>` : ''}`;
}

function badgeTone(t: TurnModel): string {
  return t.outcome === 'done'
    ? 'ok'
    : t.outcome === 'error' || t.outcome === 'interrupted'
      ? 'failed'
      : 'neutral';
}

function turnHtml(t: TurnModel): string {
  const rows: string[] = [];
  rows.push(`<dt>Asked</dt><dd><p class="asked">${h(t.asked)}</p></dd>`);
  if (t.phases.length > 0)
    rows.push(`<dt>Did</dt><dd><ul>${t.phases.map(phaseItem).join('')}</ul></dd>`);
  if (t.changed.length > 0) rows.push(`<dt>Changed</dt><dd class="files">${files(t.changed)}</dd>`);
  if (t.checks.length > 0)
    rows.push(
      `<dt>Checks</dt><dd class="checks">${t.checks
        .map((c) => `<span class="${c.ok ? 'ok' : 'bad'}">${h(c.text)}</span>`)
        .join('')}</dd>`,
    );
  if (t.decisions.length > 0)
    rows.push(
      `<dt>Decisions</dt><dd><ul>${t.decisions.map((d) => `<li data-tone="approval">${h(d)}</li>`).join('')}</ul></dd>`,
    );
  if (t.reply) rows.push(`<dt>Reply (preview)</dt><dd>${h(t.reply)}</dd>`);
  rows.push(`<dt>Result</dt><dd>${h(t.result)}</dd>`);
  if (t.failure) rows.push(`<dt>Problem</dt><dd>${h(t.failure)}</dd>`);
  const dot =
    t.color && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(t.color)
      ? ` style="background:${t.color}"`
      : '';
  return `<article class="turn"><header><h3 class="who"><span class="dot"${dot}></span>${h(t.agentName)}${t.terminal ? ' <span class="detail">terminal session</span>' : ''}</h3><span class="time">${h(clockLabel(t.startedAt))}</span><span class="badge" data-tone="${badgeTone(t)}">${h(t.outcomeText)}</span></header><dl>${rows.join('')}</dl></article>`;
}

function stat(value: string, label: string, small = ''): string {
  return `<div class="stat"><b>${h(value)}</b><span>${h(label)}</span>${small ? `<small>${h(small)}</small>` : ''}</div>`;
}

export function toHtml(model: ExportModel): string {
  const t = model.totals;
  const first = model.turns[0];
  const last = model.turns.at(-1);
  const span = first && last ? dateRange(first.startedAt, last.endedAt ?? last.startedAt) : '';
  const kind = model.scope === 'turn' ? 'run' : 'history';
  const title = `Crew ${kind}: ${model.name}`;
  const body: string[] = [];
  body.push(
    `<p class="eyebrow">Crew ${kind}</p><h1>${h(model.name)}</h1><p class="meta">${h([model.rangeLabel, span, `made ${stamp(model.generatedAt)}`].filter(Boolean).join(' · '))}</p>`,
  );
  if (model.omitted > 0)
    body.push(
      `<p class="note">${h(`${countOf(model.omitted, 'older turn is', 'older turns are')} not included: an export holds the newest 100.`)}</p>`,
    );
  if (model.turns.length === 0) {
    body.push('<p class="note">Nothing was recorded for this range.</p>');
  } else {
    body.push(
      `<div class="totals">${[
        stat(String(t.turns), t.turns === 1 ? 'turn' : 'turns'),
        stat(formatSpan(t.durationMs) || '0 s', 'time working'),
        stat(
          t.measured === 0 ? '—' : compactTokens(t.tokens),
          'tokens',
          t.measured > 0 && t.measured < t.turns
            ? `${t.measured} of ${t.turns} turns reported`
            : '',
        ),
        stat(String(t.files), t.files === 1 ? 'file changed' : 'files changed'),
        stat(
          t.testRuns === 0 ? '—' : String(t.testRuns),
          'test runs',
          t.testRuns === 0
            ? ''
            : t.failedTestRuns > 0
              ? `${t.failedTestRuns} failed`
              : 'all passed',
        ),
        stat(String(t.decisions), 'your decisions'),
      ].join('')}</div>`,
    );
    const layout = layoutFlow(model, { chrome: false });
    body.push(
      `<h2>Flowchart</h2><figure>${drawSvg(model, layout, { theme: 'auto', background: false, idPrefix: 'hx' })}</figure>`,
    );
    let day = '';
    for (const turn of model.turns) {
      const key = dayKey(turn.startedAt);
      if (key !== day) {
        day = key;
        body.push(`<h2 class="day">${h(dayLabel(turn.startedAt))}</h2>`);
      }
      body.push(turnHtml(turn));
    }
  }
  body.push(
    `<footer class="end">${h(
      model.includeReplies
        ? 'Made by Crew from what it recorded: the prompts, the steps taken, file names, test results and short reply previews. No file contents. Nothing here was summarised or rewritten by an AI.'
        : 'Made by Crew from what it recorded: the prompts, the steps taken, file names and test results. No file contents and no replies. Nothing here was summarised or rewritten by an AI.',
    )}</footer>`,
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="generator" content="Crew history export">
<title>${h(title)}</title>
<style>${css()}</style>
</head>
<body>
<main>
${body.join('\n')}
</main>
</body>
</html>
`;
}
