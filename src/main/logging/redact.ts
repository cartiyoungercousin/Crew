const REDACTED = '[redacted]';

const TOKEN_SHAPES: readonly RegExp[] = [
  /\bsk-ant-[A-Za-z0-9_-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g, // OpenAI style keys
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g, // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bAIza[0-9A-Za-z_-]{30,}/g, // Google API keys
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, // JWTs
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const AUTH_SCHEME = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi;

const SECRET_KEY_VALUE =
  /(["']?\b[\w-]*(?:authorization|auth[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|secret|password|passwd|token|bearer|cookie|credentials?)["']?\s*[:=]\s*)(["']?)([^\s"',;&}]+)/gi;

const URL_SECRET_PARAM =
  /([?&#](?:token|access_token|auth|key|api_key|apikey|code|secret|signature|sig)=)[^&#\s"']+/gi;

const URL_USERINFO = /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi;

/** Long runs that look random: 32+ hex digits, or 40+ base64url characters mixing letters and digits */
const LONG_HEX = /\b[0-9a-fA-F]{32,}\b/g;
const LONG_RANDOM = /[A-Za-z0-9_-]{40,}/g;

function looksRandom(run: string): boolean {
  return /[A-Za-z]/.test(run) && /[0-9]/.test(run) && !UUID.test(run);
}

export function redact(text: string): string {
  let out = text;
  for (const shape of TOKEN_SHAPES) out = out.replace(shape, REDACTED);
  out = out.replace(AUTH_SCHEME, (_m, scheme: string) => `${scheme} ${REDACTED}`);
  out = out.replace(
    SECRET_KEY_VALUE,
    (_m, key: string, quote: string) => `${key}${quote}${REDACTED}`,
  );
  out = out.replace(URL_SECRET_PARAM, `$1${REDACTED}`);
  out = out.replace(URL_USERINFO, `$1${REDACTED}@`);
  out = out.replace(LONG_HEX, REDACTED);
  out = out.replace(LONG_RANDOM, (run) => (looksRandom(run) ? REDACTED : run));
  return out;
}

/** Longest line the log keeps. Longer text is cut (a runaway message must not fill the disk). */
export const MAX_LOG_LINE = 2000;

export function sanitizeForLog(text: string, max: number = MAX_LOG_LINE): string {
  const flat = redact(text).replace(/\r?\n/g, ' | ');
  return flat.length > max ? `${flat.slice(0, max)}... [cut ${flat.length - max} chars]` : flat;
}
