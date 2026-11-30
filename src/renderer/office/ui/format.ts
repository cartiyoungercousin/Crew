/** 1234 -> "1.2k"; small numbers stay exact */
export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 100_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(n / 1000)}k`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    // electron wraps main-process errors as "Error invoking remote method '...': Error: <message>".
    return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
  return String(error);
}
