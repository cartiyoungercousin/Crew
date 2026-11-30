// The sky of first person (Crew House C6): colours by the hour

import { mixHex } from '../../office/scene/style/timeOfDay';

export interface SkyColors {
  zenith: string;
  horizon: string;
  ground: string;
  /** The fog: the horizon's colour, a touch deeper */
  fog: string;
  sunColor: string;
  sunDir: [number, number, number];
  // 0 = no stars .. 1 = full night sky.
  stars: number;
  // 0 = the sun is up .. 1 = well after dusk (fog and the far lawn go dark).
  night: number;
}

interface Key {
  hour: number;
  zenith: string;
  horizon: string;
  sun: string;
  stars: number;
}

const NIGHT = { zenith: '#101A3A', horizon: '#2D3562', sun: '#A8B8FF', stars: 1 };

const KEYS: readonly Key[] = [
  { hour: 0, ...NIGHT },
  { hour: 5, ...NIGHT },
  { hour: 6.3, zenith: '#6C8AC4', horizon: '#F4C4A0', sun: '#FFD9A8', stars: 0.25 },
  { hour: 8.5, zenith: '#84B6E8', horizon: '#EAF0F2', sun: '#FFF1CC', stars: 0 },
  { hour: 12, zenith: '#6CAEEA', horizon: '#E2EEF5', sun: '#FFF6DC', stars: 0 },
  { hour: 16, zenith: '#74AAE0', horizon: '#EDEFEA', sun: '#FFF0C8', stars: 0 },
  { hour: 18, zenith: '#7FA2D4', horizon: '#FFD7A6', sun: '#FFC98A', stars: 0 },
  { hour: 19.4, zenith: '#3E477C', horizon: '#E79C88', sun: '#FFB38A', stars: 0.35 },
  { hour: 20.8, ...NIGHT },
  { hour: 24, ...NIGHT },
];

const smooth = (t: number): number => t * t * (3 - 2 * t);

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
  // The sun climbs from 6 to 18 along a tilted arc; after dusk the same slot holds the moon
  const day = hour >= 6 && hour <= 18;
  const phase = day ? (hour - 6) / 12 : 0.5;
  const elevation = day ? Math.sin(phase * Math.PI) * 1.15 + 0.04 : 0.9;
  const az = day ? -0.6 + phase * 1.4 : 0.4;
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
  };
}
