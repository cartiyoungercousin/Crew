export const BUBBLE_TEMPLATE = 'Got a new task for you';
const MAX_WORDS = 6;
const MAX_CHARS = 52;
/** A "word" this long with no spaces is a path, a URL or a token: never put it on screen */
const MAX_WORD = 22;

export function bubbleTextFor(message: string): string {
  const plain = message
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/[#*_>~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = plain
    .split(' ')
    .filter((w) => w.length > 0 && w.length <= MAX_WORD && !/[\\/]|:\/\//.test(w));
  if (words.length < 2) return BUBBLE_TEMPLATE;
  const head = words.slice(0, MAX_WORDS).join(' ');
  const cut = head.length > MAX_CHARS ? head.slice(0, MAX_CHARS - 1).trimEnd() : head;
  return words.length > MAX_WORDS || head.length > MAX_CHARS ? `${cut}…` : cut;
}
