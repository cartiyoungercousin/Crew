// Pure shuffled playlist

export type Rng = () => number;

export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function pickVariation(count: number, last: number, rng: Rng): number {
  if (count <= 1) return 0;
  const pick = Math.min(count - 2, Math.floor(rng() * (count - 1)));
  return last >= 0 && last < count && pick >= last ? pick + 1 : pick;
}

/** Remembers the last variation per key */
export class VariationPicker {
  private readonly last = new Map<string, number>();

  constructor(private readonly rng: Rng = Math.random) {}

  next(key: string, count: number): number {
    const index = pickVariation(count, this.last.get(key) ?? -1, this.rng);
    this.last.set(key, index);
    return index;
  }
}

export class ShuffleQueue<T> {
  private bag: T[] = [];
  private last: T | undefined;

  constructor(
    private items: readonly T[],
    private readonly rng: Rng = Math.random,
  ) {}

  setItems(items: readonly T[]): void {
    this.items = items;
    this.bag = this.bag.filter((x) => items.includes(x));
  }

  next(avoid?: T): T | undefined {
    if (this.items.length === 0) return undefined;
    const skip = avoid ?? this.last;
    if (this.bag.length === 0) this.bag = shuffled(this.items, this.rng);
    let index = this.bag.findIndex((x) => x !== skip);
    if (index < 0) {
      // Only the skipped item is left in the bag: start a fresh round (it may be all there is).
      this.bag = shuffled(this.items, this.rng);
      index = this.bag.findIndex((x) => x !== skip);
      if (index < 0) index = 0;
    }
    const [item] = this.bag.splice(index, 1);
    this.last = item;
    return item;
  }
}
