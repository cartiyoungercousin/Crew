import { describe, expect, it } from 'vitest';
import { BURST_FAMILIES, BURST_SOFT_GAIN, BurstGate, burstFamilyOf } from './burst';

describe('BurstGate', () => {
  it('lets events outside every family through untouched', () => {
    const gate = new BurstGate();
    for (let i = 0; i < 5; i++) expect(gate.admit('keyboard', 'a', i * 10)).toBe(1);
    expect(burstFamilyOf('hover')).toBeUndefined();
  });

  it('plays one agent finishing in full, chime and stinger together', () => {
    const gate = new BurstGate();
    expect(gate.admit('doneChime', 'a', 1000)).toBe(1);
    expect(gate.admit('stingerDone', 'a', 1000)).toBe(1);
  });

  it('three agents finishing at once: the first in full, the second softer without its stinger, the third dropped', () => {
    const gate = new BurstGate();
    expect(gate.admit('doneChime', 'a', 0)).toBe(1);
    expect(gate.admit('stingerDone', 'a', 0)).toBe(1);
    expect(gate.admit('doneChime', 'b', 300)).toBe(BURST_SOFT_GAIN);
    expect(gate.admit('stingerDone', 'b', 300)).toBe(0);
    expect(gate.admit('doneChime', 'c', 600)).toBe(0);
    expect(gate.admit('stingerDone', 'c', 600)).toBe(0);
  });

  it('is back to a full cue once the window has passed', () => {
    const gate = new BurstGate();
    const w = BURST_FAMILIES['done']!.windowMs;
    gate.admit('doneChime', 'a', 0);
    gate.admit('doneChime', 'b', 100);
    expect(gate.admit('doneChime', 'c', 100 + w)).toBe(1);
    expect(gate.admit('stingerDone', 'c', 100 + w)).toBe(1);
  });

  it('a steady stream of dropped cues never keeps the family silent for good', () => {
    const gate = new BurstGate();
    const w = BURST_FAMILIES['done']!.windowMs;
    gate.admit('doneChime', 'a', 0);
    gate.admit('doneChime', 'b', 200); // soft
    let heard = 0;
    // a new agent every 400 ms for a while: some of them must be heard again
    for (let i = 0; i < 20; i++) if (gate.admit('doneChime', `x${i}`, 400 + i * 400) > 0) heard++;
    expect(heard).toBeGreaterThanOrEqual(Math.floor((20 * 400) / w));
  });

  it('two tool requests of one agent 100 ms apart are one ding-dong (and one stinger)', () => {
    const gate = new BurstGate();
    expect(gate.admit('approvalKnock', 'a', 0)).toBe(1);
    expect(gate.admit('stingerApproval', 'a', 0)).toBe(1);
    expect(gate.admit('approvalKnock', 'a', 100)).toBe(0);
    expect(gate.admit('stingerApproval', 'a', 100)).toBe(0);
  });

  it('a new request from the same agent after the owner answered is news (softer while the first still rings)', () => {
    const gate = new BurstGate();
    gate.admit('approvalKnock', 'a', 0);
    expect(gate.admit('approvalKnock', 'a', 900)).toBe(BURST_SOFT_GAIN);
    expect(gate.admit('approvalKnock', 'a', 900 + 2000)).toBe(1);
  });

  it('keeps the families apart: an error right after a done still sounds in full', () => {
    const gate = new BurstGate();
    gate.admit('doneChime', 'a', 0);
    gate.admit('doneChime', 'b', 10);
    expect(gate.admit('errorThud', 'c', 20)).toBe(1);
    expect(gate.admit('stingerError', 'c', 20)).toBe(1);
  });

  it('answers to approvals: several answered in a row make one reply', () => {
    const gate = new BurstGate();
    expect(gate.admit('approvalAllow', 'a', 0)).toBe(1);
    expect(gate.admit('approvalAllow', 'a', 120)).toBe(0);
    expect(gate.admit('approvalDeny', 'b', 200)).toBe(BURST_SOFT_GAIN);
    expect(gate.admit('approvalAllow', 'a', 800)).toBe(1);
  });

  it('creaks a chair once per sitting down, however often the walk stops on the way', () => {
    const gate = new BurstGate();
    expect(gate.admit('chairCreak', 'a', 0)).toBe(1);
    expect(gate.admit('chairCreak', 'a', 700)).toBe(0);
    expect(gate.admit('chairCreak', 'a', 1900)).toBe(0);
    expect(gate.admit('chairCreak', 'b', 2000)).toBe(BURST_SOFT_GAIN);
    expect(gate.admit('chairCreak', 'a', 9000)).toBe(1);
  });

  it('a stinger with no chime before it plays alone when the family is quiet, never inside a busy window', () => {
    const gate = new BurstGate();
    expect(gate.admit('stingerDone', 'a', 0)).toBe(1);
    gate.admit('doneChime', 'b', 500);
    expect(gate.admit('stingerDone', 'c', 900)).toBe(0);
  });
});
