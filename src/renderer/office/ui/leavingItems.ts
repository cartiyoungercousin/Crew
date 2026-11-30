export class LeavingItems<T extends { id: string }> {
  private previous: readonly T[] = [];
  private gone: readonly T[] = [];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly onChange: (gone: readonly T[]) => void,
    private readonly lastsMs: () => number,
  ) {}

  update(items: readonly T[]): void {
    const now = new Set(items.map((i) => i.id));
    const left = this.previous.filter((p) => !now.has(p.id));
    const back = this.gone.filter((g) => now.has(g.id));
    this.previous = items;
    if (left.length === 0 && back.length === 0) return;
    for (const item of back) this.stop(item.id);
    for (const item of left) {
      this.stop(item.id);
      this.timers.set(
        item.id,
        setTimeout(() => {
          this.timers.delete(item.id);
          this.publish(this.gone.filter((g) => g.id !== item.id));
        }, this.lastsMs()),
      );
    }
    const drop = new Set([...left, ...back].map((i) => i.id));
    this.publish([...this.gone.filter((g) => !drop.has(g.id)), ...left]);
  }

  dispose(): void {
    for (const id of [...this.timers.keys()]) this.stop(id);
    this.gone = [];
    this.previous = [];
  }

  private stop(id: string): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }

  private publish(gone: readonly T[]): void {
    this.gone = gone;
    this.onChange(gone);
  }
}
