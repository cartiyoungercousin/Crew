// small text helpers for what the user (or a model file) writes into a name or a credit line. Pure.

export function stripControls(text: string, keepNewlines = false): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) as number;
    const control = code < 0x20 || code === 0x7f;
    out += control && !(keepNewlines && code === 0x0a) ? ' ' : ch;
  }
  return out;
}
