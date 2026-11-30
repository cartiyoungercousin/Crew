// Ember's pose as a pure function (no three.js): a handful of 0..1 knobs in, the angle of every
// joint out

export interface EmberKnobs {
  curl: number;
  stretch: number;
  gait: number;
  gaitPhase: number;
  // 0..1: in the air, mid hop. `lean` -1 (launching, nose up) .. 1 (landing, nose down).
  air: number;
  lean: number;
  sit: number;
  look: number;
  lookUp: number;
  eyes: number;
  /** 0..1 each: an ear flick */
  earL: number;
  earR: number;
  // Tail wag, 0 still .. 1 happy, and where it is in the wag (radians).
  wag: number;
  wagPhase: number;
  // -1..1: a breath (the chest rising).
  breath: number;
}

export const REST_KNOBS: EmberKnobs = {
  curl: 0,
  stretch: 0,
  gait: 0,
  gaitPhase: 0,
  air: 0,
  lean: 0,
  sit: 0,
  look: 0,
  lookUp: 0,
  eyes: 1,
  earL: 0,
  earR: 0,
  wag: 0.15,
  wagPhase: 0,
  breath: 0,
};

export interface EmberPose {
  bodyY: number;
  bodyPitch: number;
  bodyScaleY: number;
  /** The hip pitch of each leg (positive = foot back) and how long the legs are (tucked when curled) */
  legs: { fl: number; fr: number; bl: number; br: number };
  legScaleY: number;
  neck: { pitch: number; yaw: number; roll: number };
  earL: { pitch: number; roll: number };
  earR: { pitch: number; roll: number };
  // The four tail segments, root to tip.
  tail: readonly { yaw: number; pitch: number }[];
  // 0.08 (eyes shut) .. 1.
  eyeScaleY: number;
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export const STAND_Y = 0.115;
export const CURL_Y = 0.05;

// The pose for these knobs. Total: every knob is clamped, so it never returns a NaN or a wild
// angle.
export function emberPose(k: EmberKnobs): EmberPose {
  const curl = clamp01(k.curl);
  const stretch = clamp01(k.stretch) * (1 - curl);
  const gait = clamp01(k.gait) * (1 - curl);
  const air = clamp01(k.air);
  const sit = clamp01(k.sit) * (1 - curl);
  const look = Math.max(-1, Math.min(1, k.look));
  const lookUp = Math.max(-1, Math.min(1, k.lookUp));
  const eyes = clamp01(k.eyes);
  const p = k.gaitPhase;

  const swing = 0.78 * gait;
  let fl = Math.sin(p) * swing;
  let br = Math.sin(p) * swing;
  let fr = Math.sin(p + Math.PI) * swing;
  let bl = Math.sin(p + Math.PI) * swing;
  // play bow: forelegs reach forward, hind legs stand straight
  fl = lerp(fl, -0.85, stretch);
  fr = lerp(fr, -0.85, stretch);
  bl = lerp(bl, 0.12, stretch);
  br = lerp(br, 0.12, stretch);
  // sitting: forelegs straight down under the raised chest, hind legs folded forward under the
  // haunches
  fl = lerp(fl, 0.55, sit);
  fr = lerp(fr, 0.55, sit);
  bl = lerp(bl, -1.25, sit);
  br = lerp(br, -1.25, sit);
  // in the air: forelegs forward, hind legs back
  fl = lerp(fl, -0.95, air);
  fr = lerp(fr, -0.95, air);
  bl = lerp(bl, 0.95, air);
  br = lerp(br, 0.95, air);
  // curled: every leg folded under him
  fl = lerp(fl, -1.25, curl);
  fr = lerp(fr, -1.3, curl);
  bl = lerp(bl, -1.0, curl);
  br = lerp(br, -1.05, curl);

  const bob = Math.abs(Math.sin(p)) * 0.011 * gait;
  let bodyY = STAND_Y + bob + k.breath * 0.002 * (1 - curl);
  let bodyPitch = Math.sin(p * 2) * 0.03 * gait;
  bodyPitch = lerp(bodyPitch, 0.42, stretch); // nose down
  bodyY = lerp(bodyY, 0.098, stretch);
  bodyPitch = lerp(bodyPitch, -0.6, sit);
  bodyY = lerp(bodyY, 0.135, sit);
  bodyPitch = lerp(bodyPitch, k.lean * 0.45, air);
  bodyY = lerp(bodyY, STAND_Y + 0.03, air);
  bodyY = lerp(bodyY, CURL_Y, curl);
  bodyPitch = lerp(bodyPitch, 0, curl);
  const bodyScaleY =
    lerp(1, 0.88, curl) * (1 + 0.03 * k.breath * curl + 0.012 * k.breath * (1 - curl));
  const legScaleY = lerp(1, 0.45, curl);

  const neckPitch = lerp(
    lerp(-lookUp * 0.35, -0.35, stretch) + sit * -0.5 - bodyPitch * 0.35 * (1 - curl),
    0.95,
    curl,
  );
  const neckYaw = lerp(look * 0.9, 1.15, curl);
  const neckRoll = lerp(look * -0.08, -0.28, curl);
  const earDown = curl; // flat while he sleeps
  const earBase = (side: 1 | -1): { pitch: number; roll: number } => ({
    pitch: lerp(0, -0.85, earDown),
    // outward is negative roll on the left (+x) ear and positive on the right ear
    roll: lerp(side * -0.16, side * -0.55, earDown),
  });
  const eL = earBase(1);
  const eR = earBase(-1);
  const flickL = clamp01(k.earL);
  const flickR = clamp01(k.earR);

  const wagAmp = clamp01(k.wag) * (1 - curl);
  const sway = Math.sin(k.wagPhase);
  const tail: { yaw: number; pitch: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const wag = sway * wagAmp * (0.16 + i * 0.07);
    // a trotting fox carries the tail level; standing, it droops a little; in the air it streams
    // out
    const pitch = lerp(lerp(0.2 - i * 0.04, -0.05, gait), -0.05, air) + sit * 0.35;
    const wrapYaw = -[0.62, 0.72, 0.62, 0.52][i]!;
    tail.push({
      yaw: lerp(wag, wrapYaw, curl),
      pitch: lerp(pitch, 0.04, curl),
    });
  }

  return {
    bodyY,
    bodyPitch,
    bodyScaleY,
    legs: { fl, fr, bl, br },
    legScaleY,
    neck: { pitch: neckPitch, yaw: neckYaw, roll: neckRoll },
    earL: { pitch: eL.pitch + flickL * 0.35, roll: eL.roll + flickL * 0.38 },
    earR: { pitch: eR.pitch + flickR * 0.35, roll: eR.roll - flickR * 0.38 },
    tail,
    eyeScaleY: lerp(0.08, 1, eyes),
  };
}

// The knobs for each state of the brain at `t` seconds into it (a blend is the model's job
export const NAP_KNOBS: EmberKnobs = { ...REST_KNOBS, curl: 1, eyes: 0, wag: 0 };
