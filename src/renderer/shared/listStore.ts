// A renderer-side copy of a list that main owns (reviews, task cards, guard rules, collisions...)

export interface ListStoreSource<T> {
  list: () => Promise<T>;
  /** Subscribe to broadcasts; returns the unsubscribe */
  onChanged: (listener: (value: T) => void) => () => void;
}

export class ListStore<T> {
  private value: T;
  private readonly reactListeners = new Set<() => void>();
  private started = false;
  private gotBroadcast = false;
  private frame = 0;

  constructor(
    private readonly source: () => ListStoreSource<T>,
    initial: T,
    private readonly label = 'list',
  ) {
    this.value = initial;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const source = this.source();
    source.onChanged((value) => {
      this.gotBroadcast = true;
      this.set(value);
    });
    void source
      .list()
      .then((value) => {
        if (!this.gotBroadcast) this.set(value);
      })
      .catch((error) => console.error(`[crew] ${this.label} failed`, error));
  }

  set(value: T): void {
    this.value = value;
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.notify();
    });
    // requestAnimationFrame is paused while a window is hidden: notify on a timer too.
    window.setTimeout(() => {
      if (this.frame === 0) return;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.notify();
    }, 250);
  }

  private notify(): void {
    for (const listener of this.reactListeners) listener();
  }

  get(): T {
    return this.value;
  }

  getSnapshot = (): T => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.reactListeners.add(listener);
    return () => this.reactListeners.delete(listener);
  };
}
