// A tiny clock abstraction so the mock agent's "human-ish" delays can be run instantly in tests.

export interface Scheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realScheduler: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class ManualScheduler implements Scheduler {
  now = 0;
  private nextId = 1;
  private tasks: { id: number; at: number; fn: () => void }[] = [];

  setTimeout(fn: () => void, ms: number): number {
    const id = this.nextId++;
    this.tasks.push({ id, at: this.now + Math.max(0, ms), fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.tasks = this.tasks.filter((t) => t.id !== handle);
  }

  get pending(): number {
    return this.tasks.length;
  }

  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const next = this.earliest();
      if (!next || next.at > end) break;
      this.fire(next);
    }
    this.now = end;
  }

  runAll(maxTasks = 10_000): void {
    for (let i = 0; i < maxTasks; i++) {
      const next = this.earliest();
      if (!next) return;
      this.fire(next);
    }
    throw new Error('ManualScheduler.runAll: too many tasks (infinite loop?)');
  }

  private earliest() {
    return this.tasks.reduce<(typeof this.tasks)[number] | undefined>(
      (best, t) => (!best || t.at < best.at || (t.at === best.at && t.id < best.id) ? t : best),
      undefined,
    );
  }

  private fire(task: { id: number; at: number; fn: () => void }): void {
    this.tasks = this.tasks.filter((t) => t.id !== task.id);
    this.now = Math.max(this.now, task.at);
    task.fn();
  }
}
