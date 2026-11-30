import { ANIM_STATES, type AnimChoice, type AnimState } from '@shared/character';

const pool = (...entries: [string, number][]): AnimChoice[] =>
  entries.map(([ref, weight]) => ({ ref, weight }));

export const DEFAULT_ANIMATIONS: Readonly<Record<AnimState, readonly AnimChoice[]>> = {
  idle: pool(
    ['clip:Sitting_Idle_Loop', 4],
    ['clip:Idle_Loop', 4],
    ['proc:idle.rest', 3],
    ['proc:idle.lookAround', 1.4],
    ['proc:idle.stretch', 1.2],
    ['proc:idle.chin', 1.1],
    ['proc:idle.tapDesk', 1],
    ['proc:idle.sip', 0.9],
    ['proc:idle.phone', 0.8],
    ['proc:idle.handsBehindHead', 0.9],
    ['proc:idle.swivel', 0.7],
    ['proc:idle.yawn', 0.6],
    ['clip:Sitting_Talking_Loop', 0.7],
    ['clip:Idle_FoldArms_Loop', 1],
    ['clip:Idle_TalkingPhone_Loop', 0.9],
    ['clip:Idle_Talking_Loop', 0.6],
    ['clip:Consume', 0.6],
    ['clip:Idle_No_Loop', 0.5],
  ),
  walk: pool(['clip:Walk_Loop', 3], ['clip:Walk_Formal_Loop', 1], ['proc:locomotion.walk', 0.02]),
  run: pool(['clip:Jog_Fwd_Loop', 3], ['clip:Sprint_Loop', 1], ['proc:locomotion.run', 0.02]),
  sit: pool(['clip:Sitting_Idle_Loop', 3], ['proc:idle.rest', 1]),
  standUp: pool(['clip:Idle_Loop', 3], ['proc:idle.stand', 1]),
  type: pool(
    ['proc:type.fast', 5],
    ['proc:type.slow', 2],
    ['proc:type.lean', 1.5],
    ['proc:type.scroll', 1.2],
  ),
  read: pool(['proc:read.pages', 4], ['proc:read.lean', 2], ['proc:read.scan', 2]),
  think: pool(
    ['proc:think.chin', 4],
    ['proc:think.hold', 2.5],
    ['proc:think.scratch', 1.5],
    ['proc:think.lookUp', 1.2],
  ),
  runCommand: pool(['proc:run.button', 4], ['proc:run.focus', 2]),
  web: pool(['proc:web.globe', 1], ['clip:Interact', 0.8]),
  needsApproval: pool(
    ['proc:approval.wave', 3],
    ['proc:approval.waveBoth', 1.5],
    ['proc:approval.point', 1.5],
  ),
  celebrate: pool(
    ['clip:Dance_Loop', 2.2],
    ['proc:celebrate.arms', 2],
    ['proc:celebrate.fistPump', 2],
    ['proc:celebrate.clap', 1.5],
    ['proc:celebrate.thumbsUp', 1.5],
    ['proc:celebrate.cheer', 1.5],
    ['proc:celebrate.dance', 1],
    ['clip:Yes', 0.9],
  ),
  slump: pool(
    ['proc:slump.headInHands', 3],
    ['proc:slump.desk', 2],
    ['proc:slump.temples', 2],
    ['proc:slump.ceiling', 1.5],
  ),
  shrug: pool(['proc:shrug.crossed', 3], ['proc:shrug.open', 2]),
  subagentSend: pool(['proc:subagent.send', 1]),
  pickUp: pool(['clip:PickUp_Table', 3], ['proc:pickUp', 1]),
  carry: pool(['clip:Idle_Loop', 3], ['proc:idle.stand', 1]),
  handOver: pool(['proc:handOver', 1]),
  receive: pool(['clip:Yes', 3], ['proc:receive', 1]),
  wave: pool(['proc:wave', 1]),
  entrance: pool(['clip:Walk_Loop', 3], ['proc:locomotion.walk', 0.02]),
  exit: pool(['clip:Walk_Loop', 3], ['proc:locomotion.walk', 0.02]),
};

/** A character's map with the shared default filled in for every state it leaves out */
export function resolveAnimations(
  own: Readonly<Partial<Record<AnimState, readonly AnimChoice[]>>>,
): Record<AnimState, readonly AnimChoice[]> {
  const out = {} as Record<AnimState, readonly AnimChoice[]>;
  for (const state of ANIM_STATES) {
    const mine = own[state];
    out[state] = mine && mine.length > 0 ? mine : DEFAULT_ANIMATIONS[state];
  }
  return out;
}
