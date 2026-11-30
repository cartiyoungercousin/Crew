import { CLIPS, bump, lerp, type Clip } from './clips';
import type { Pose } from './pose';

function hold(pose: Pose, tapL = 0, tapR = 0): void {
  pose.arm('left', {
    down: 0.75,
    fwd: 1.05,
    yaw: -0.42,
    elbow: 1.0 + tapL * 0.06,
    pronate: 1.1,
  });
  pose.arm('right', {
    down: 0.75,
    fwd: 1.05,
    yaw: 0.42,
    elbow: 1.0 + tapR * 0.06,
    pronate: 1.1,
  });
  pose.hand('left', 0.45 + tapL * 0.08, 0.9);
  pose.hand('right', 0.45 + tapR * 0.08, 0.9);
}

function stand(pose: Pose, t: number): void {
  pose.rot('spine', -0.05);
  pose.rot('chest', -0.03);
  pose.hips.y += Math.sin(t * 1.3) * 0.002;
}

const idle: Clip = (pose, t) => {
  stand(pose, t);
  hold(pose);
  pose.rot('head', -0.12, Math.sin(t * 0.5) * 0.22, Math.sin(t * 0.37) * 0.04);
};

const editing: Clip = (pose, t) => {
  stand(pose, t);
  // typing on the glass: thumbs alternate; the head dips to the screen between short looks up
  const a = Math.sin(t * 22);
  const b = Math.sin(t * 22 + 2.3);
  hold(pose, a, b);
  const look = bump(t % 4.2, 2.6, 3.4, 0.3);
  pose.rot('head', lerp(-0.1, -0.18, look) + Math.sin(t * 5) * 0.012, lerp(0.0, 0.2, look), 0);
};

const reading: Clip = (pose, t) => {
  stand(pose, t);
  hold(pose);
  // the eyes sweep along the lines, and back for the next one
  pose.rot('head', -0.12, Math.sin(t * 1.2) * 0.26, Math.sin(t * 0.6) * 0.03);
};

const thinking: Clip = (pose, t) => {
  stand(pose, t);
  hold(pose);
  // a tilt of the head and a look up and away, as if the answer were up there
  const look = bump(t % 5, 1.2, 3.6, 0.7);
  pose.rot('head', lerp(-0.12, -0.28, look), lerp(0.05, 0.3, look), lerp(-0.04, -0.14, look));
  pose.rot('neck', 0, 0, lerp(0, -0.04, look));
};

const running: Clip = (pose, t) => {
  stand(pose, t);
  // a thumb pressing "go", then watching the screen for the result
  const press = bump(t % 2.6, 0.2, 0.55, 0.12);
  hold(pose, 0, press * 2);
  pose.rot('head', -0.1 - press * 0.04, Math.sin(t * 2.2) * 0.1, 0);
};

const web: Clip = (pose, t) => {
  stand(pose, t);
  hold(pose, Math.sin(t * 3) * 0.6, 0);
  // scrolling: the head follows the page up and down a little, and looks round now and then
  pose.rot('head', -0.12 + Math.sin(t * 1.4) * 0.05, Math.sin(t * 0.6) * 0.3, 0);
};

export const TABLET_STATES: ReadonlySet<string> = new Set([
  'idle',
  'editing',
  'reading',
  'thinking',
  'running',
  'web',
]);

/** The helper's clips: its working states, standing. Everything else is the shared table's. */
export const HELPER_CLIPS: Readonly<Record<string, Clip>> = {
  ...CLIPS,
  idle,
  editing,
  reading,
  thinking,
  running,
  web,
};
