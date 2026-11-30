// What the user had typed in the quick-chat bar.

let text = '';
let error: string | null = null;

export const barDraft = {
  read(): { text: string; error: string | null } {
    return { text, error };
  },
  typed(next: string): void {
    text = next;
  },
  // the message is on its way: the box is empty for the next one, unless the user typed on since.
  sending(message: string): void {
    if (text === message) text = '';
  },
  /** the message did not go: its words come back (never over what was typed since), with the reason */
  failed(message: string, reason: string | null): void {
    if (text === '') text = message;
    error = reason;
  },
  // The reason was shown or the user typed on.
  clearError(): void {
    error = null;
  },
  /** for tests */
  reset(): void {
    text = '';
    error = null;
  },
};
