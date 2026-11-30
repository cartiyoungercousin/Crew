/** A session found by reading its files: it was running before Crew looked */
export const DISCOVERED_PROMPT =
  '(This session was already running when Crew found it, so its prompt was not seen.)';
// The first event of a turn whose start Crew missed.
export const IMPLICIT_PROMPT =
  '(Crew joined while this was already running, so the prompt was not seen.)';
export const FOUND_RUNNING_PROMPT =
  '(Crew found this session already running, so the prompt was not seen.)';
export const HELPERS_PROMPT = '(Helpers started earlier are still running in the background.)';
export const EARLIER_PROMPT = '(Earlier in the terminal.)';

const UNSEEN = new Set([
  DISCOVERED_PROMPT,
  IMPLICIT_PROMPT,
  FOUND_RUNNING_PROMPT,
  HELPERS_PROMPT,
  EARLIER_PROMPT,
]);

export function isUnseenPrompt(text: string): boolean {
  return UNSEEN.has(text.trim());
}
