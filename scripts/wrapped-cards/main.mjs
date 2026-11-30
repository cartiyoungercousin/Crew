// The Electron side of sheet.mjs: one window nobody sees, the page, and the pictures it hands back.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';

const [html, jobsFile, out] = process.argv.slice(-3);
const say = (...words) => process.stdout.write(`${words.join(' ')}\n`);
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({
      show: false,
      width: 800,
      height: 600,
      webPreferences: { offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false },
    });
    win.webContents.on('console-message', (e) => say('page:', e.message));
    await win.loadFile(html);
    const run = (code) => win.webContents.executeJavaScript(code);
    for (const job of JSON.parse(readFileSync(jobsFile, 'utf8'))) {
      if (job.kind === 'sheet') {
        const args = [job.asks, job.cols, job.cell, job.gap]
          .map((v) => JSON.stringify(v))
          .join(',');
        const [w, h] = await run(`cards.sheet(${args})`);
        win.setContentSize(w, h);
        await new Promise((r) => setTimeout(r, 500));
        await run('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
        const image = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
        writeFileSync(join(out, `${job.name}.png`), image.toPNG());
      } else if (job.kind === 'single') {
        const url = await run(`cards.single(${JSON.stringify(job.ask)})`);
        writeFileSync(join(out, `${job.name}.png`), Buffer.from(url.split(',')[1], 'base64'));
      } else {
        const t = await run(`cards.time(${JSON.stringify(job.ask)})`);
        const r = (v) => v.toFixed(2);
        say(
          `${job.name}: rough ${r(t.rough)} ms, make ${r(t.make)} ms, calls ${r(t.call)} ms, painted ${r(t.frame)} ms, worst ${r(t.worst)} ms`,
        );
      }
      if (job.name) say('done', job.name);
    }
    app.quit();
  })
  .catch((error) => {
    say('FAILED', error?.stack ?? error);
    app.exit(1);
  });
