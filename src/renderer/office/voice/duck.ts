export type DuckHandler = (on: boolean) => void;

let handler: DuckHandler | null = null;

export function setDuckHandler(fn: DuckHandler | null): void {
  handler = fn;
}

export function duck(on: boolean): void {
  try {
    handler?.(on);
  } catch (error) {
    console.warn('[crew] duck handler failed', error);
  }
}
