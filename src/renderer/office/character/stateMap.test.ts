import { describe, expect, it } from 'vitest';
import { URGENT_STATES, VISUAL_STATES } from '@shared/agent';
import { CLIPS } from './clips';
import { DEFAULT_ANIMATIONS } from './defaults';
import {
  DONE_CELEBRATION_SECONDS,
  DONE_REST,
  STATE_SPECS,
  clipIdFor,
  postureFor,
  poseStateFor,
} from './stateMap';

describe('DONE_REST: how a finished agent rests', () => {
  it('opens with the lean-back a person has, and every person ref is in the default idle pool', () => {
    expect(Object.keys(DONE_REST)[0]).toBe('proc:idle.handsBehindHead');
    const idle = DEFAULT_ANIMATIONS.idle.map((c) => c.ref);
    for (const ref of Object.keys(DONE_REST).filter((r) => r.startsWith('proc:idle.')))
      expect(idle, ref).toContain(ref);
  });

  it('gives an animal its own refs, and never asks for a phone call or a folded-arms fidget', () => {
    expect(Object.keys(DONE_REST).some((r) => r.startsWith('proc:animal.'))).toBe(true);
    expect(Object.keys(DONE_REST).join(' ')).not.toMatch(/phone|Talking|FoldArms/);
  });

  it('only leans the pool: every multiplier is a positive number', () => {
    for (const weight of Object.values(DONE_REST)) expect(weight).toBeGreaterThan(0);
  });

  it('still lets the celebration play first, then the rest', () => {
    expect(poseStateFor('done', 0)).toBe('done');
    expect(poseStateFor('done', DONE_CELEBRATION_SECONDS + 0.1)).toBe('idle');
  });
});

describe('state -> clip / props selection', () => {
  it('has a spec and a clip for every visual state', () => {
    for (const state of VISUAL_STATES) {
      expect(STATE_SPECS[state], state).toBeDefined();
      expect(CLIPS[state], state).toBeTypeOf('function');
    }
    expect(CLIPS.walk).toBeTypeOf('function');
  });

  it('plays the walk cycle only while moving', () => {
    expect(clipIdFor('editing', true)).toBe('walk');
    expect(clipIdFor('editing', false)).toBe('editing');
  });

  it('matches the SPEC table for postures, places and props', () => {
    expect(STATE_SPECS.web.location).toBe('globe');
    expect(STATE_SPECS.web.posture).toBe('standing');
    expect(STATE_SPECS.needs_approval.posture).toBe('standing');
    expect(STATE_SPECS.needs_approval.props).toContain('approvalMark');
    expect(STATE_SPECS.error.props).toContain('errorMark');
    expect(STATE_SPECS.thinking.props).toContain('thoughtBubble');
    expect(STATE_SPECS.reading.props).toContain('papers');
    expect(STATE_SPECS.running.props).toContain('bigButton');
    expect(STATE_SPECS.done.props).toContain('confetti');
    expect(STATE_SPECS.editing.monitor).toBe('code');
    expect(STATE_SPECS.running.monitor).toBe('terminal');
    expect(STATE_SPECS.idle.monitor).toBe('idle');
    expect(VISUAL_STATES.filter((s) => STATE_SPECS[s].globeSpin)).toEqual(['web']);
  });

  it('only the web state leaves the desk', () => {
    expect(VISUAL_STATES.filter((s) => STATE_SPECS[s].location !== 'desk')).toEqual(['web']);
  });

  it('every urgent state shows an attention mark', () => {
    for (const state of URGENT_STATES) {
      const props = STATE_SPECS[state].props;
      expect(props.includes('approvalMark') || props.includes('errorMark')).toBe(true);
    }
  });

  it('done celebrates, then settles into the idle pose', () => {
    expect(poseStateFor('done', 0)).toBe('done');
    expect(poseStateFor('done', DONE_CELEBRATION_SECONDS - 0.01)).toBe('done');
    expect(poseStateFor('done', DONE_CELEBRATION_SECONDS)).toBe('idle');
    expect(poseStateFor('editing', 99)).toBe('editing');
  });
});

describe('postureFor: where a body is while it needs the owner', () => {
  it('keeps an animal that needs approval up on its chair, where the office camera can see it', () => {
    expect(postureFor('needs_approval', true)).toBe('seated');
    expect(postureFor('needs_approval', false)).toBe('standing');
  });

  it('leaves every other state as the table says, for people and animals alike', () => {
    for (const state of VISUAL_STATES) {
      if (state === 'needs_approval') continue;
      expect(postureFor(state, true), state).toBe(STATE_SPECS[state].posture);
      expect(postureFor(state, false), state).toBe(STATE_SPECS[state].posture);
    }
  });
});
