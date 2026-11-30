// Pure helpers for the asset pipeline (scripts/assets-pipeline.mjs, scripts/catalog-build.mjs,
// tools/catalog/*).

export interface FootprintRect {
  w: number;
  d: number;
  dx?: number;
  dz?: number;
}

const round = (n: number, places = 3): number => {
  const k = 10 ** places;
  return Math.round(n * k) / k + 0; // + 0 turns -0 into 0
};

export function rotateFootprint(fp: FootprintRect, yaw: number): FootprintRect {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = fp.dx ?? 0;
  const dz = fp.dz ?? 0;
  // three.js rotateY: x' = x cos + z sin, z' = -x sin + z cos
  const ox = dx * c + dz * s;
  const oz = -dx * s + dz * c;
  const w = Math.abs(fp.w * c) + Math.abs(fp.d * s);
  const d = Math.abs(fp.w * s) + Math.abs(fp.d * c);
  const out: FootprintRect = { w: round(w), d: round(d) };
  if (Math.abs(ox) > 1e-6) out.dx = round(ox);
  if (Math.abs(oz) > 1e-6) out.dz = round(oz);
  return out;
}

export function snapUp(v: number, quantum = 0.25, tolerance = 0.06): number {
  return Math.max(quantum, Math.ceil((v - tolerance) / quantum - 1e-9) * quantum);
}

const srgbToLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

export function hexToLinear(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => srgbToLinear(parseInt(h.slice(i, i + 2), 16) / 255)) as [
    number,
    number,
    number,
  ];
}

export interface SnapTables {
  // Kenney material name -> palette hex (toon.ts KENNEY_TOKENS).
  kenneyTokens: Record<string, string>;
  snapExtra: string[];
}

export function snapKenney(name: string, linear: [number, number, number], t: SnapTables): string {
  const named = t.kenneyTokens[name];
  if (named) return named.toUpperCase();
  const targets = [...new Set([...Object.values(t.kenneyTokens), ...t.snapExtra])];
  let best = targets[0] ?? '#DCD6CC';
  let bestD = Infinity;
  for (const hex of targets) {
    const c = hexToLinear(hex);
    const d = (linear[0] - c[0]) ** 2 + (linear[1] - c[1]) ** 2 + (linear[2] - c[2]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = hex;
    }
  }
  return best.toUpperCase();
}

export interface DefMaterialInput {
  flat: Record<string, string>;
  custom: Set<string>;
  overrides: Record<string, string>;
  packMap: Record<string, string>;
  tables: SnapTables;
}

export function resolveDefMaterials(input: DefMaterialInput): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, hex] of Object.entries(input.flat).sort(([a], [b]) => a.localeCompare(b))) {
    if (input.overrides[name]) out[name] = input.overrides[name].toUpperCase();
    else if (input.packMap[name]) out[name] = input.packMap[name].toUpperCase();
    else if (input.custom.has(name)) out[name] = hex.toUpperCase();
    else out[name] = snapKenney(name, hexToLinear(hex), input.tables);
  }
  return out;
}
