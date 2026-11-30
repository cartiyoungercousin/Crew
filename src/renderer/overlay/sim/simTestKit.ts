// Helpers the overlay's simulation tests share (a seeded crew on a 1707 x 1019 work area, stepped
// at 30 Hz).

import { Simulation } from './Simulation';

export const DT = 1 / 30;

export const COLORS = [
  '#f28b82',
  '#f6b26b',
  '#e8c547',
  '#7cc9a2',
  '#74b9e8',
  '#c19be0',
  '#ee8fb8',
  '#8e9bea',
];

export function makeSim(
  n: number,
  options: Partial<ConstructorParameters<typeof Simulation>[0]> = {},
): Simulation {
  const sim = new Simulation({
    width: 1707,
    height: 1019,
    seed: 7,
    hourOf: () => 14,
    quiet: { enabled: true, start: 22, end: 7 },
    ...options,
  });
  for (let i = 0; i < n; i++)
    sim.addBuddy({ id: `a${i}`, name: `Agent ${i}`, color: COLORS[i % COLORS.length]! });
  return sim;
}

export function run(sim: Simulation, seconds: number, each?: (t: number) => void): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    sim.step(DT);
    each?.(sim.time);
  }
}
