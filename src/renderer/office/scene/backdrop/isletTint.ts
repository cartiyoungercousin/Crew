import { Color } from 'three';
import { neutralPrecompensate } from '../style/lighting';
import type { Season } from './motion';

export interface IsletFrame {
  time: number;
  frozenAt: number;
  reduced: boolean;
  /** The automatic quality step (0 = the full look): from step 2 the water and the mist stand still */
  step: number;
  night: number;
  season: Season;
  rain: number;
  frozen: number;
  light: Color;
  mist: Color;
  smoke: Color;
  glint: Color;
  lamp: Color;
  cover: { rgb: Color; alpha: number; snow: boolean };
}

export function newIsletFrame(): IsletFrame {
  return {
    time: 0,
    frozenAt: 0,
    reduced: false,
    step: 0,
    night: 0,
    season: 'summer',
    rain: 0,
    frozen: 0,
    light: new Color(1, 1, 1),
    mist: new Color(),
    smoke: new Color(),
    glint: new Color(),
    lamp: new Color(),
    cover: { rgb: new Color(), alpha: 0, snow: false },
  };
}

export const NIGHT_LIGHT = '#A3B3EA';

const scratch = new Color();
const nightLight = new Color(NIGHT_LIGHT);

function paint(target: Color, light: Color, hex: string, compensate: boolean): void {
  target.set(hex).multiply(light);
  if (compensate) target.copy(neutralPrecompensate(target));
}

/** Fill the colours of a frame for this moment */
export function fillIsletColours(f: IsletFrame, cloudHex: string, compensate: boolean): void {
  scratch.set(cloudHex);
  f.light.copy(scratch).lerp(nightLight, f.night);
  paint(f.mist, f.light, '#EEF7FF', compensate);
  paint(f.smoke, f.light, '#F6F1EA', compensate);
  f.glint.set('#FFFFFF').lerp(scratch.set('#FFF3CF'), f.night);
  if (compensate) f.glint.copy(neutralPrecompensate(f.glint));
  f.lamp.set('#FFD98A');
  if (compensate) f.lamp.copy(neutralPrecompensate(f.lamp));
  if (f.season === 'winter') {
    paint(f.cover.rgb, f.light, '#F7FAFD', compensate);
    f.cover.alpha = 0.96;
    f.cover.snow = true;
  } else if (f.season === 'autumn') {
    paint(f.cover.rgb, f.light, '#E3B455', compensate);
    f.cover.alpha = 0.5;
    f.cover.snow = false;
  } else {
    f.cover.alpha = 0;
    f.cover.snow = false;
  }
}
