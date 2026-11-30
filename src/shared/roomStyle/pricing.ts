// Every price of the room shop comes through here, so the whole economy of looks can be retuned in
// one place

export const LEVEL_PRICE_FACTOR = 2.5;

export const DECOR_PRICE_FACTOR = 2.5;
export const DEAR_FROM = 300;
export const DEAR_FACTOR = 2.8;
export const ASPIRATIONAL_FROM = 600;
export const ASPIRATIONAL_FACTOR = 3.2;

export function tidy(n: number): number {
  const step = n < 100 ? 5 : n < 1000 ? 10 : 50;
  return Math.max(step, Math.round(n / step) * step);
}

export function decorPrice(design: number): number {
  const factor =
    design >= ASPIRATIONAL_FROM
      ? ASPIRATIONAL_FACTOR
      : design >= DEAR_FROM
        ? DEAR_FACTOR
        : DECOR_PRICE_FACTOR;
  return tidy(design * factor);
}

export function levelPrice(design: number): number {
  return Math.round(design * LEVEL_PRICE_FACTOR);
}
