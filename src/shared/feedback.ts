// "Send feedback" (beta testers)

// The GitHub repository whose "new issue" page the issue button opens ("user/name"). Change it
// here.
export const FEEDBACK_REPO = 'cartiyoungercousin/Crew';

export const FEEDBACK_EMAIL = '';

export const FEEDBACK_LOG_LINES = 200;

export const RELEASE_TAG = 'Beta';

export const FEEDBACK_IPC = {
  prepare: 'feedback:prepare',
  /** renderer -> main (invoke): ask for a folder, write the .zip there */
  save: 'feedback:save',
  open: 'feedback:open',
  reveal: 'feedback:reveal',
  // renderer -> main (invoke): forget the screenshot taken for the form (it was only ever in
  // memory)
  discard: 'feedback:discard',
} as const;

export interface FeedbackPrepared {
  diagnostics: string;
  logLines: number;
  /** A small preview of the screenshot of the office window, or null when it could not be taken */
  screenshotPreview: string | null;
  versionLine: string;
}

export interface FeedbackSaveInput {
  message: string;
  /** Include the diagnostics block (default on in the form) */
  includeDiagnostics: boolean;
  diagnostics: string;
  // Include the screenshot taken when the form opened.
  includeScreenshot: boolean;
}

export type FeedbackSaveResult =
  | { ok: true; file: string; folder: string; includes: string[] }
  | { ok: false; canceled: true }
  | { ok: false; canceled?: false; error: string };

export type FeedbackLinkKind = 'email' | 'issue';

export interface FeedbackApi {
  prepare(): Promise<FeedbackPrepared>;
  save(input: FeedbackSaveInput): Promise<FeedbackSaveResult>;
  open(kind: FeedbackLinkKind): Promise<{ ok: true } | { ok: false; error: string }>;
  reveal(): Promise<{ ok: true } | { ok: false; error: string }>;
  discard(): Promise<void>;
}

// "Crew 0.1.0 Beta"
export function versionLine(version: string): string {
  return `Crew ${version} ${RELEASE_TAG}`;
}

export function windowTitle(version: string): string {
  return versionLine(version);
}

export function feedbackSubject(message: string, version: string): string {
  const first = message.trim().split(/\r?\n/)[0] ?? '';
  const flat = first.replace(/\s+/g, ' ');
  const cut = flat.length > 70 ? `${flat.slice(0, 67).trimEnd()}...` : flat;
  const tag = `Crew ${version} feedback`;
  return cut === '' ? tag : `${tag}: ${cut}`;
}
