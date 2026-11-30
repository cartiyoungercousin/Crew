// Local-only crash and error logging.

import { app, crashReporter } from 'electron';
import { join } from 'node:path';
import { setLogSink } from '../log';
import { describeChildGone, describeError, describeRenderGone, isCleanExit } from './describe';
import { FileLogger } from './FileLogger';
import {
  describePreviousSession,
  markSessionEnd,
  markSessionStart,
  sessionMarkerPath,
} from './sessionMarker';

export interface Logging {
  logger: FileLogger;
  logsDir: string;
  crashDumpsDir: string;
  /** True if the previous run ended without a clean exit */
  previousSessionEndedUnexpectedly: boolean;
  endSession: () => void;
}

let installed: Logging | null = null;

export function initLogging(): Logging {
  if (installed) return installed;
  const userData = app.getPath('userData');
  const logsDir = join(userData, 'logs');
  const logger = new FileLogger({ dir: logsDir });

  // Minidumps stay on this computer. (No submitURL: there is nowhere to send them.)
  crashReporter.start({ uploadToServer: false, compress: true });
  const crashDumpsDir = app.getPath('crashDumps');

  setLogSink((level, text) => logger.write(level, text));

  process.on('uncaughtException', (error) => {
    logger.write('error', `uncaught exception: ${describeError(error)}`);
  });
  process.on('unhandledRejection', (reason) => {
    logger.write('error', `unhandled rejection: ${describeError(reason)}`);
  });
  app.on('render-process-gone', (_event, contents, details) => {
    logger.write('error', describeRenderGone(details, contents.getURL()));
  });
  app.on('child-process-gone', (_event, details) => {
    if (isCleanExit(details)) return;
    logger.write('error', describeChildGone(details));
  });

  const markerPath = sessionMarkerPath(userData);
  const start = markSessionStart(markerPath, {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    version: app.getVersion(),
  });
  logger.write(
    'info',
    `Crew ${app.getVersion()} starting (${app.isPackaged ? 'packaged' : 'from source'}, ` +
      `${process.platform} ${process.arch}, electron ${process.versions.electron}, ` +
      `chrome ${process.versions.chrome}, node ${process.versions.node}, pid ${process.pid})`,
  );
  if (start.previousEndedUnexpectedly) {
    logger.write('warn', describePreviousSession(start.previous));
  }

  installed = {
    logger,
    logsDir,
    crashDumpsDir,
    previousSessionEndedUnexpectedly: start.previousEndedUnexpectedly,
    endSession: () => {
      logger.write('info', 'Crew quit cleanly');
      markSessionEnd(markerPath);
    },
  };
  return installed;
}
