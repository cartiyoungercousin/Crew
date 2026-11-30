import { describe, expect, it } from 'vitest';
import { BEHAVIORS, BEHAVIOR_BY_ID, POOL_WEIGHT } from './registry';
import { workScriptFor } from './work';
import { VISUAL_STATES } from '@shared/agent';
import { POSE_IDS, PROP_KINDS } from '../sim/vocab';

describe('the behaviour registry covers the catalog (ART_DIRECTION_V2 section C)', () => {
  const nums = new Set(BEHAVIORS.map((d) => d.num));

  it('has every solo idle (1-10), walk and run (11-12), the social behaviours (19-22 and 24-29) and cursor curiosity (34): nothing that climbs (13-18) and no head stack (23)', () => {
    for (const n of [
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 34,
    ]) {
      expect(nums.has(n), `catalog #${n}`).toBe(true);
    }
  });

  it('keeps the catalog weights', () => {
    const w = (id: string) => BEHAVIOR_BY_ID.get(id)!.weight;
    expect([
      w('sit_kick'),
      w('stretch_yawn'),
      w('look_wave'),
      w('sip_mug'),
      w('doze_stand'),
    ]).toEqual([10, 8, 6, 7, 5]);
    expect([
      w('keepy_uppy'),
      w('read_prone'),
      w('corner_peek'),
      w('fishing'),
      w('solo_tower'),
    ]).toEqual([5, 5, 4, 3, 3]);
    expect([w('walk'), w('run')]).toEqual([10, 6]);
    expect([w('soccer'), w('high_five'), w('tag'), w('piggyback')]).toEqual([5, 8, 4, 3]);
    expect([w('rps'), w('paper_plane'), w('juggling'), w('coop_tower'), w('coffee_chat')]).toEqual([
      6, 5, 3, 3, 6,
    ]);
  });

  it('flags the big behaviours and the group sizes of the catalog', () => {
    for (const id of ['soccer', 'tag', 'coop_tower', 'nap_pile', 'solo_tower']) {
      expect(BEHAVIOR_BY_ID.get(id)!.big, id).toBe(true);
    }
    for (const id of ['high_five', 'piggyback', 'rps', 'paper_plane', 'juggling', 'coffee_chat']) {
      expect(BEHAVIOR_BY_ID.get(id)!.big, id).not.toBe(true);
    }
    expect(BEHAVIOR_BY_ID.get('tag')!.group).toEqual([2, 3]);
    expect(BEHAVIOR_BY_ID.get('soccer')!.group).toEqual([2, 2]);
    expect(BEHAVIOR_BY_ID.get('nap_pile')!.group![0]).toBe(2);
  });

  it('only naps run in quiet hours; the nap pile only at night', () => {
    const quiet = BEHAVIORS.filter((d) => d.quietOk)
      .map((d) => d.id)
      .sort();
    expect(quiet).toEqual(['doze_stand', 'nap_pile', 'sleep_sit']);
    expect(BEHAVIOR_BY_ID.get('nap_pile')!.nightOnly).toBe(true);
  });

  it('under reduced motion only calm, non-moving things are allowed', () => {
    const ok = BEHAVIORS.filter((d) => d.reducedOk)
      .map((d) => d.id)
      .sort();
    expect(ok).toEqual(['nap_pile', 'sit_calm', 'sleep_sit']);
  });

  it('nothing climbs: no wall, ceiling, perch, shimmy, parachute or head stack behaviour, and no wall slot rule', () => {
    for (const d of BEHAVIORS) {
      expect(d.id, d.id).not.toMatch(/wall|climb|ceiling|perch|shimmy|parachute|head_stack|slide/);
      expect((d as { wall?: boolean }).wall, d.id).toBeUndefined();
    }
    expect(BEHAVIOR_BY_ID.has('wall')).toBe(false);
    expect(BEHAVIOR_BY_ID.has('wall_perch')).toBe(false);
    expect(BEHAVIOR_BY_ID.has('head_stack')).toBe(false);
  });

  it('the pose and prop vocabulary has no climbing in it either', () => {
    for (const gone of [
      'climb',
      'hang',
      'shimmy',
      'perch',
      'parachute',
      'flat',
      'shoulders',
      'top',
    ]) {
      expect((POSE_IDS as readonly string[]).includes(gone), gone).toBe(false);
      expect((PROP_KINDS as readonly string[]).includes(gone), gone).toBe(false);
    }
  });

  it('the pools make up the pick', () => {
    expect(POOL_WEIGHT.idle + POOL_WEIGHT.move + POOL_WEIGHT.social).toBeCloseTo(1);
  });

  it('has unique ids', () => {
    expect(new Set(BEHAVIORS.map((d) => d.id)).size).toBe(BEHAVIORS.length);
  });
});

describe('work states (catalog 36-43)', () => {
  it('every visual state but idle has its own script', () => {
    for (const v of VISUAL_STATES) {
      if (v === 'idle') expect(workScriptFor(v)).toBeNull();
      else expect(workScriptFor(v), v).toBeTypeOf('function');
    }
  });
  it('editing, thinking, reading, web, running, approval, error and done are all different scripts', () => {
    const scripts = [
      'editing',
      'thinking',
      'reading',
      'web',
      'running',
      'needs_approval',
      'error',
      'done',
    ].map((v) => workScriptFor(v as never));
    expect(new Set(scripts).size).toBe(scripts.length);
  });
});
