import { mixHex } from '../../office/scene/style/timeOfDay';

export interface SkyColors {
  zenith: string;
  horizon: string;
  ground: string;
  // The fog: the horizon's colour, a touch deeper.
  fog: string;
  sunColor: string;
  sunDir: [number, number, number];
  // 0 = no stars .. 1 = full night sky.
  stars: number;
  night: number;
  disc: number;
  // The wide warm glow round a low sun (golden hour, dawn), 0..1.
  glow: number;
}

interface Key {
  hour: number;
  zenith: string;
  horizon: string;
  sun: string;
  stars: number;
  glow: number;
}

const NIGHT = { zenith: '#101A3A', horizon: '#2D3562', sun: '#A8B8FF', stars: 1, glow: 0 };

const KEYS: readonly Key[] = [
  { hour: 0, ...NIGHT },
  { hour: 5, ...NIGHT },
  { hour: 6.3, zenith: '#6C8AC4', horizon: '#F4C4A0', sun: '#FFD9A8', stars: 0.25, glow: 0.4 },
  { hour: 8.5, zenith: '#84B6E8', horizon: '#EAF0F2', sun: '#FFF1CC', stars: 0, glow: 0.12 },
  { hour: 12, zenith: '#6CAEEA', horizon: '#E2EEF5', sun: '#FFF6DC', stars: 0, glow: 0.05 },
  { hour: 15.5, zenith: '#74AAE0', horizon: '#EDEFEA', sun: '#FFF0C8', stars: 0, glow: 0.1 },
  { hour: 17.5, zenith: '#8A9ED6', horizon: '#FFCF98', sun: '#FFC77C', stars: 0, glow: 0.55 },
  { hour: 18.5, zenith: '#6A74B4', horizon: '#FFAE86', sun: '#FFA474', stars: 0.08, glow: 0.6 },
  { hour: 19.4, zenith: '#3E477C', horizon: '#E79C88', sun: '#FFB38A', stars: 0.35, glow: 0.25 },
  { hour: 20.8, ...NIGHT },
  { hour: 24, ...NIGHT },
];

const smooth = (t: number): number => t * t * (3 - 2 * t);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const SUNSET_END = 19.6;
const SUNRISE_START = 5.6;
const MOON_FULL = 20.8;
const MOON_FADE = 5;

export function skyFor(hourIn: number): SkyColors {
  const hour = Number.isFinite(hourIn) ? ((hourIn % 24) + 24) % 24 : 12;
  let i = 0;
  while (i < KEYS.length - 2 && hour >= (KEYS[i + 1] as Key).hour) i++;
  const a = KEYS[i] as Key;
  const b = KEYS[i + 1] as Key;
  const t = smooth(Math.min(1, Math.max(0, (hour - a.hour) / (b.hour - a.hour))));
  const zenith = mixHex(a.zenith, b.zenith, t);
  const horizon = mixHex(a.horizon, b.horizon, t);
  const sun = mixHex(a.sun, b.sun, t);
  const stars = a.stars + (b.stars - a.stars) * t;
  const glow = a.glow + (b.glow - a.glow) * t;
  // The sun climbs from 6 to 18 along a tilted arc and carries on below the horizon either side of
  // it
  const sunUp = hour >= SUNRISE_START && hour <= SUNSET_END;
  const phase = (hour - 6) / 12;
  const elevation = sunUp ? Math.sin(phase * Math.PI) * 1.15 + 0.04 : 0.9;
  const az = sunUp ? -0.6 + phase * 1.4 : 0.4;
  let disc = 1;
  if (!sunUp) {
    disc =
      hour > SUNSET_END
        ? smooth(clamp01((hour - SUNSET_END) / (MOON_FULL - SUNSET_END)))
        : hour < MOON_FADE
          ? 1
          : 1 - smooth(clamp01((hour - MOON_FADE) / (SUNRISE_START - MOON_FADE)));
  }
  const cosE = Math.cos(elevation);
  const dir: [number, number, number] = [
    Math.sin(az) * cosE,
    Math.sin(elevation),
    Math.cos(az) * cosE,
  ];
  return {
    zenith,
    horizon,
    ground: mixHex(horizon, '#7C8C70', 0.5),
    fog: horizon,
    sunColor: sun,
    sunDir: dir,
    stars,
    night: stars >= 0.99 ? 1 : Math.max(0, stars - 0.2) / 0.8,
    disc,
    glow,
  };
}
