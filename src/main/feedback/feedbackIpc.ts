// "Send feedback": the main-process side

import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, release, version as osVersion } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { AppInfo } from '@shared/appInfo';
import {
  FEEDBACK_EMAIL,
  FEEDBACK_IPC,
  FEEDBACK_LOG_LINES,
  FEEDBACK_REPO,
  versionLine,
  type FeedbackLinkKind,
  type FeedbackPrepared,
  type FeedbackSaveInput,
  type FeedbackSaveResult,
} from '@shared/feedback';
import { createDevFolderPicker } from '../devFolderPicks';
import { log, logError } from '../log';
import {
  buildDiagnostics,
  buildReport,
  cleanLine,
  feedbackFileName,
  pathRoots,
  readRecentLogLines,
} from './diagnostics';
import { buildIssueUrl, buildMailto, isAllowedFeedbackLink, type LinkInput } from './links';
import { createZip, type ZipEntry } from './zip';

export interface FeedbackDeps {
  getAppInfo: () => AppInfo;
}

interface Saved {
  file: string;
  link: LinkInput;
}

let screenshot: Buffer | null = null;
let saved: Saved | null = null;

const MAX_MESSAGE = 20000;
const MAX_DIAGNOSTICS = 200000;

function osLine(): string {
  const name = process.platform === 'win32' ? osVersion() : process.platform;
  return `${name} ${release()}`.trim();
}

function currentDiagnostics(deps: FeedbackDeps): { text: string; lines: number } {
  const info = deps.getAppInfo();
  const roots = pathRoots(info, homedir(), dirname(info.paths.exe));
  const logLines = readRecentLogLines(info.paths.logs, FEEDBACK_LOG_LINES);
  return {
    text: buildDiagnostics({ info, osLine: osLine(), logLines, roots }),
    lines: logLines.length,
  };
}

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function parseSaveInput(raw: unknown): FeedbackSaveInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['includeDiagnostics'] !== 'boolean' || typeof r['includeScreenshot'] !== 'boolean')
    return null;
  return {
    message: asText(r['message'], MAX_MESSAGE),
    includeDiagnostics: r['includeDiagnostics'],
    diagnostics: asText(r['diagnostics'], MAX_DIAGNOSTICS),
    includeScreenshot: r['includeScreenshot'],
  };
}

// Development only (an unpackaged run with CREW_DEV_FEEDBACK_LINKS=<file>)
async function openLink(url: string): Promise<void> {
  const sink = process.env['CREW_DEV_FEEDBACK_LINKS'];
  if (!app.isPackaged && sink) {
    appendFileSync(
      sink,
      `${url}
`,
    );
    return;
  }
  await shell.openExternal(url);
}

/** Width of the screenshot preview shown in the feedback window (real pixels) */
const PREVIEW_WIDTH = 1600;

export function registerFeedbackIpc(deps: FeedbackDeps): void {
  const devFolders = createDevFolderPicker(process.env, app.isPackaged);
  ipcMain.handle(FEEDBACK_IPC.prepare, async (event): Promise<FeedbackPrepared> => {
    const info = deps.getAppInfo();
    const { text, lines } = currentDiagnostics(deps);
    screenshot = null;
    let preview: string | null = null;
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win && !win.isMinimized() && win.isVisible()) {
        const image = await win.webContents.capturePage();
        if (!image.isEmpty()) {
          screenshot = image.toPNG();
          const size = image.getSize();
          const preview1x =
            size.width > PREVIEW_WIDTH
              ? image.resize({ width: PREVIEW_WIDTH, quality: 'best' })
              : image;
          preview = `data:image/jpeg;base64,${preview1x.toJPEG(88).toString('base64')}`;
        }
      }
    } catch (error) {
      logError('feedback: could not take a screenshot:', error);
    }
    return {
      diagnostics: text,
      logLines: lines,
      screenshotPreview: preview,
      versionLine: versionLine(info.version),
    };
  });

  ipcMain.handle(FEEDBACK_IPC.save, async (event, raw: unknown): Promise<FeedbackSaveResult> => {
    const input = parseSaveInput(raw);
    if (!input) return { ok: false, error: 'Bad request.' };
    try {
      const info = deps.getAppInfo();
      const roots = pathRoots(info, homedir(), dirname(info.paths.exe));
      const win = BrowserWindow.fromWebContents(event.sender);
      const options: Electron.OpenDialogOptions = {
        title: 'Choose where to save your feedback file',
        defaultPath: app.getPath('desktop'),
        buttonLabel: 'Save here',
        properties: ['openDirectory', 'createDirectory'],
      };
      const dev = devFolders.next();
      const picked =
        dev !== undefined
          ? { canceled: dev === null, filePaths: dev === null ? [] : [dev] }
          : win
            ? await dialog.showOpenDialog(win, options)
            : await dialog.showOpenDialog(options);
      const folder = picked.canceled ? null : (picked.filePaths[0] ?? null);
      if (folder === null) return { ok: false, canceled: true };

      // What the form showed, cleaned once more (cheap, and the renderer is never trusted with a
      // secret).
      const diagnostics = input.includeDiagnostics
        ? input.diagnostics
            .split(/\r?\n/)
            .map((line) => cleanLine(line, roots))
            .join('\n')
        : null;
      const when = new Date();
      const entries: ZipEntry[] = [
        {
          name: 'report.txt',
          data: Buffer.from(buildReport(input.message, diagnostics, when), 'utf8'),
        },
      ];
      const includes = ['What happened'];
      if (diagnostics !== null) includes.push('Version, system and recent log lines');
      if (input.includeScreenshot && screenshot) {
        entries.push({ name: 'screenshot.png', data: screenshot });
        includes.push('Screenshot of the office window');
      }
      mkdirSync(folder, { recursive: true });
      const file = join(folder, feedbackFileName(when));
      writeFileSync(file, createZip(entries, when));
      saved = {
        file,
        link: {
          message: input.message,
          version: info.version,
          osLine: `${osLine()}, ${info.arch}`,
          zipName: basename(file),
        },
      };
      log(`feedback: saved ${entries.length} file(s) to a zip chosen by the owner`);
      return { ok: true, file, folder, includes };
    } catch (error) {
      logError('feedback: could not save:', error);
      return {
        ok: false,
        error: `Could not save the file: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  });

  ipcMain.handle(
    FEEDBACK_IPC.open,
    async (_event, kind: unknown): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (kind !== 'email' && kind !== 'issue') return { ok: false, error: 'Bad request.' };
      if (!saved) return { ok: false, error: 'Save the feedback first.' };
      const url =
        (kind as FeedbackLinkKind) === 'email'
          ? buildMailto(FEEDBACK_EMAIL, saved.link)
          : buildIssueUrl(FEEDBACK_REPO, saved.link);
      if (url === null || !isAllowedFeedbackLink(url))
        return { ok: false, error: 'The feedback address is not set up in this build.' };
      try {
        await openLink(url);
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: `Could not open it: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
  );

  ipcMain.handle(FEEDBACK_IPC.reveal, (): { ok: true } | { ok: false; error: string } => {
    if (!saved) return { ok: false, error: 'Nothing saved yet.' };
    shell.showItemInFolder(saved.file);
    return { ok: true };
  });

  ipcMain.handle(FEEDBACK_IPC.discard, (): void => {
    screenshot = null;
  });
}
