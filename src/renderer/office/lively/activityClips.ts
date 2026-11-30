import { addProc } from '../character/catalog';
import { TYPING_HIPS_FORWARD, bump, lerp } from '../character/clips';
import { armTo, rest } from '../character/reactionClips';

const seatedOr = (seated: boolean, a: number, b: number): number => (seated ? a : b);

function add(id: string, seconds: number, fn: Parameters<typeof addProc>[1]): void {
  addProc(id, fn, seconds, { oneShot: true });
}

// ---- a stretch at the desk

add('act.deskStretch', 3.6, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.2, 3.1, 0.8);
  const roll = bump(t, 2.6, 3.5, 0.3) * Math.sin((t - 2.6) * 7);
  for (const side of ['left', 'right'] as const) {
    const s = side === 'left' ? 1 : -1;
    // hands up over the head and a little together (laced fingers)
    armTo(
      pose,
      p.seated,
      side,
      { down: -1.55, fwd: -0.05, yaw: -s * 0.18, elbow: 0.2, pronate: 0.2 },
      k,
    );
    pose.hand(side, lerp(0.28, 0.5, k), 0.4);
  }
  pose.rot('spine', -0.08 * k);
  pose.rot('chest', -0.2 * k + roll * 0.02);
  pose.rot('head', -0.22 * k, 0, 0);
  pose.rot('neck', -0.06 * k);
  pose.mouth = bump(t, 0.9, 2.3, 0.5) * 0.18; // a breath in
  pose.hips.y += k * 0.006;
});

add('act.neckRoll', 3.4, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.15, 3.2, 0.5);
  const turn = bump(t, 0.5, 2.9, 0.4);
  const a = (t - 0.5) * 2.4;
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.45, fwd: 0.05, yaw: -0.15, elbow: 2.55, pronate: 0.4, wrist: 0.1 },
    k,
  );
  pose.hand('right', 0.3, 0.3);
  armTo(pose, p.seated, 'left', { down: seatedOr(p.seated, 1.1, 1.38) }, k);
  pose.rot(
    'head',
    0.12 * k + Math.sin(a) * 0.12 * turn,
    Math.cos(a) * 0.22 * turn,
    Math.sin(a) * 0.14 * turn,
  );
  pose.rot('neck', 0.04 * k, 0, 0);
  pose.rot('spine', 0.02 * k);
});

// ---- rubbing the eyes

add('act.eyeRub', 3.2, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.15, 2.9, 0.5);
  const rub = bump(t, 0.7, 2.4, 0.25);
  armTo(
    pose,
    p.seated,
    'right',
    {
      down: 0.46,
      fwd: 1.22,
      yaw: 0.38 + Math.sin(t * 9) * 0.04 * rub,
      elbow: 2.55,
      pronate: -0.6,
      wrist: 0.35 + Math.sin(t * 9 + 1) * 0.06 * rub,
    },
    k,
  );
  pose.hand('right', 0.2, 0.3);
  armTo(
    pose,
    p.seated,
    'left',
    { down: seatedOr(p.seated, 1.12, 1.38), elbow: seatedOr(p.seated, 0.9, 0.1) },
    k,
  );
  pose.rot('spine', 0.05 * k);
  pose.rot('chest', 0.06 * k);
  pose.rot('head', 0.28 * k, Math.sin(t * 1.6) * 0.03 * rub, -0.05 * k);
  pose.rot('neck', 0.08 * k);
});

add('act.notepad', 6.4, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.35, 6.0, 0.5);
  const up = bump(t, 3.0, 3.9, 0.3);
  pose.rot('spine', 0.08 * k);
  pose.rot('chest', 0.22 * k);
  if (p.seated) pose.hips.z += TYPING_HIPS_FORWARD * k;
  pose.rot('head', (0.1 - 0.08 * up) * k, 0.1 * k + Math.sin(t * 0.8) * 0.04 * k, -0.04 * k);
  // placeholder arms (the IK takes the wrists to the pad): both forearms forward, right one a
  // little lower
  for (const side of ['left', 'right'] as const) {
    const s = side === 'left' ? 1 : -1;
    armTo(
      pose,
      p.seated,
      side,
      {
        down: 1.35,
        fwd: 0.62,
        yaw: s * 0.2,
        twist: -0.68,
        elbow: 0.86,
        pronate: 0.6,
        wrist: side === 'right' ? Math.sin(t * 13) * 0.12 : 0,
      },
      k,
    );
    pose.hand(side, side === 'right' ? 0.62 : 0.3, 0.3);
  }
});

// ---- shaking out the wrists

add('act.wristShake', 2.6, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.1, 2.4, 0.4);
  const shake = bump(t, 0.4, 1.9, 0.2) * Math.sin(t * 22);
  for (const side of ['left', 'right'] as const) {
    const s = side === 'left' ? 1 : -1;
    // elbows in at the sides, forearms lifted off the keys in front of the chest, the hands shaken
    // loose
    armTo(
      pose,
      p.seated,
      side,
      {
        down: 1.3,
        fwd: 0.5,
        yaw: s * 0.12,
        elbow: 1.55,
        pronate: 0.45,
        wrist: s * shake * 0.45,
      },
      k,
    );
    pose.hand(side, lerp(0.28, 0.04, k), 0.05);
  }
  pose.rot('head', 0.05 * k, 0, 0);
  pose.rot('chest', 0.04 * k);
});

// ---- a quick look at the phone

add('act.phoneCheck', 6.4, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.2, 6.0, 0.6);
  const scroll = Math.sin(t * 3.4);
  armTo(
    pose,
    p.seated,
    'right',
    { down: 1.0, fwd: 0.95, yaw: -0.15, elbow: 1.6, pronate: 0.55, wrist: -0.15 },
    k,
  );
  pose.hand('right', lerp(0.28, 0.5, k), 0.2 + 0.25 * Math.abs(scroll) * k);
  armTo(
    pose,
    p.seated,
    'left',
    { down: seatedOr(p.seated, 1.1, 1.36), elbow: seatedOr(p.seated, 0.95, 0.1) },
    k,
  );
  pose.rot('spine', 0.05 * k);
  pose.rot('chest', 0.05 * k);
  pose.rot(
    'head',
    0.26 * k + Math.max(0, scroll) * 0.03 * k,
    0.08 * k + Math.sin(t * 0.7) * 0.03 * k,
    -0.04 * k,
  );
});

// ---- sketching on the whiteboard

add('act.sketch', 9, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.4, 8.5, 0.6);
  const look = bump(t, 4.6, 6.4, 0.5); // the hand comes down to the chin: a step back to look at it
  const strokes = (1 - look) * k;
  const sweep = Math.sin(t * 2.3) * 0.2 * strokes;
  const dab = Math.sin(t * 5.1) * 0.06 * strokes;
  armTo(
    pose,
    p.seated,
    'right',
    {
      down: lerp(1.0 + dab, 0.8, look),
      fwd: lerp(1.62 + sweep * 0.3, 0.8, look),
      yaw: lerp(-0.1 + sweep, 0, look),
      elbow: lerp(0.55 + dab * 2, 2.25, look),
      pronate: lerp(0.2, -0.3, look),
      wrist: lerp(sweep * 0.5, 0.2, look),
    },
    k,
  );
  pose.hand('right', lerp(0.7, 0.55, look), 0.4);
  // the left hand on the hip
  armTo(pose, p.seated, 'left', { down: 0.75, fwd: -0.1, twist: -1.3, elbow: 1.9 }, k);
  pose.rot('spine', (0.04 - 0.05 * look) * k);
  pose.rot('chest', (0.06 - 0.06 * look) * k);
  pose.rot(
    'head',
    (-0.04 + 0.1 * look) * k,
    (Math.sin(t * 1.1) * 0.08 + look * 0.18) * k,
    -0.1 * look,
  );
});

// ---- looking something up

add('act.lookup', 8.4, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const reachOut = bump(t, 0.2, 2.3, 0.5);
  const reachBack = bump(t, 6.9, 8.3, 0.45);
  const reach = Math.max(reachOut, reachBack);
  const read = bump(t, 2.2, 7.1, 0.5);
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.95, fwd: 1.7, yaw: 0.12, elbow: 0.45, pronate: 0.2 },
    reach,
  );
  pose.hand('right', lerp(0.3, 0.7, reach), 0.35);
  pose.rot('spine', 0.04 * reach + 0.06 * read);
  pose.rot('chest', 0.05 * reach + 0.08 * read);
  // eyes down on the pages, scanning, a slow nod of understanding at the end
  pose.rot('head', -0.06 * reach + 0.38 * read, Math.sin(t * 1.5) * 0.1 * read, 0);
  pose.add(
    'head',
    Math.max(0, Math.sin(Math.max(0, t - 5.6) * 5)) * 0.07 * bump(t, 5.6, 6.6, 0.2),
    0,
    0,
  );
});

// ---- pouring a coffee

add('act.pour', 3.2, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.2, 3.0, 0.5);
  const press = bump(t, 0.6, 1.2, 0.15);
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.9, fwd: 1.5 + press * 0.1, yaw: 0.1, elbow: 0.75 - press * 0.15, pronate: 0.4 },
    k,
  );
  pose.hand('right', lerp(0.3, 0.5, k), 0.3);
  armTo(pose, p.seated, 'left', { down: 1.15, fwd: 1.15, yaw: -0.15, elbow: 1.0, pronate: 0.7 }, k);
  pose.hand('left', lerp(0.3, 0.8, k), 0.4);
  pose.rot('spine', 0.05 * k);
  pose.rot('chest', 0.07 * k);
  pose.rot('head', 0.26 * k, Math.sin(t * 0.7) * 0.05 * k, 0);
});

// ---- looking out of the window

add('act.windowGaze', 8, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.5, 7.4, 0.8);
  const fold = bump(t, 1.8, 7.0, 0.8);
  armTo(
    pose,
    p.seated,
    'left',
    { down: 0.95, fwd: 0.78, yaw: 0.45, elbow: 2.1, pronate: 0.3 },
    fold,
  );
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.9, fwd: 0.82, yaw: -0.45, elbow: 2.15, pronate: 0.3 },
    fold,
  );
  pose.rot('spine', -0.03 * k);
  pose.rot(
    'head',
    (-0.1 + Math.sin(t * 0.5) * 0.05) * k,
    Math.sin(t * 0.37) * 0.16 * k,
    Math.sin(t * 0.45) * 0.03 * k,
  );
  pose.hips.y += Math.sin(t * 0.9) * 0.002 * k;
  pose.mouth = bump(t, 5.0, 6.2, 0.4) * 0.1; // a small breath out
});

// ---- a chat, speaking

add('act.chatTalk', 3.6, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.2, 3.4, 0.4);
  const mouth = bump(t, 0.3, 3.2, 0.3);
  const gesture = Math.sin(t * 4.4);
  armTo(
    pose,
    p.seated,
    'right',
    {
      down: 0.95,
      fwd: 0.95 + gesture * 0.12,
      yaw: -0.2,
      elbow: 1.2 + gesture * 0.25,
      pronate: 0.5,
      wrist: gesture * 0.15,
    },
    k,
  );
  pose.hand('right', 0.22, 0.2);
  armTo(pose, p.seated, 'left', { down: 1.2, fwd: 0.3, elbow: 0.7 }, k);
  pose.rot('head', 0.02 + Math.sin(t * 3.1) * 0.05 * k, Math.sin(t * 1.3) * 0.12 * k, 0);
  pose.rot('chest', 0.02 * k);
  pose.mouth = mouth * (0.12 + 0.16 * Math.abs(Math.sin(t * 7.2)));
});

// ---- a chat, listening

add('act.chatListen', 3.2, (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.2, 3.0, 0.4);
  armTo(pose, p.seated, 'left', { down: 0.95, fwd: 0.78, yaw: 0.45, elbow: 2.1, pronate: 0.3 }, k);
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.9, fwd: 0.82, yaw: -0.45, elbow: 2.15, pronate: 0.3 },
    k,
  );
  const nod = Math.max(0, Math.sin(t * 2.6)) * 0.09;
  pose.rot('head', 0.03 * k + nod * k, Math.sin(t * 0.9) * 0.08 * k, -0.07 * k);
});
