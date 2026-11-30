// unzips the whisper.cpp release with Windows PowerShell's Expand-Archive (no new dependency)

import { execFile } from 'node:child_process';

export type ExecFileFn = typeof execFile;

export function extractZip(
  zipPath: string,
  destDir: string,
  run: ExecFileFn = execFile,
): Promise<void> {
  return new Promise((resolve, reject) => {
    run(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        'Expand-Archive -LiteralPath $env:CREW_ZIP -DestinationPath $env:CREW_DEST -Force',
      ],
      {
        windowsHide: true,
        timeout: 120_000,
        env: { ...process.env, CREW_ZIP: zipPath, CREW_DEST: destDir },
      },
      (error, _stdout, stderr) => {
        if (error) reject(new Error(String(stderr || error.message).trim() || 'Unzip failed.'));
        else resolve();
      },
    );
  });
}
