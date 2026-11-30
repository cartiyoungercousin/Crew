import { describe, expect, it } from 'vitest';
import { BUBBLE_TEMPLATE } from './bubbleText';
import {
  MAX_QUEUED_GESTURES,
  MAX_QUEUED_TRIPS,
  OwnerReactionQueue,
  reactionFor,
  type Reaction,
  type ReactionContext,
} from './ownerReactions';

const known = new Set(['a', 'b', 'c', 'd', 'e']);
const ctx = (reducedMotion = false): ReactionContext => ({
  reducedMotion,
  knownAgent: (id) => known.has(id),
});
const idle = { travelling: false };
const walking = { travelling: true };

describe('reactionFor (what each of the owner own actions asks the avatar to do)', () => {
  it('a message becomes a visit with the first words as the bubble', () => {
    expect(
      reactionFor(
        { type: 'message', agentId: 'a', text: 'Please fix the login page bug today' },
        ctx(),
      ),
    ).toEqual({ kind: 'visit', agentId: 'a', text: 'Please fix the login page bug…' });
    expect(reactionFor({ type: 'message', agentId: 'a', text: '`x`' }, ctx())).toMatchObject({
      text: BUBBLE_TEMPLATE,
    });
  });

  it('allow is a thumbs-up and deny a held palm, both toward the agent', () => {
    expect(reactionFor({ type: 'allow', agentId: 'b' }, ctx())).toEqual({
      kind: 'gesture',
      gesture: 'thumbsUp',
      towardId: 'b',
    });
    expect(reactionFor({ type: 'deny', agentId: 'b' }, ctx())).toEqual({
      kind: 'gesture',
      gesture: 'hold',
      towardId: 'b',
    });
  });

  it('a broadcast to someone claps once; to nobody does nothing', () => {
    expect(reactionFor({ type: 'broadcast', agentIds: ['a', 'b'] }, ctx())).toEqual({
      kind: 'gesture',
      gesture: 'clap',
      towardId: null,
    });
    expect(reactionFor({ type: 'broadcast', agentIds: [] }, ctx())).toBeNull();
  });

  it('a workflow start pins a card on the whiteboard', () => {
    expect(reactionFor({ type: 'workflow', workflowId: 'w1' }, ctx())).toEqual({
      kind: 'pin',
      workflowId: 'w1',
    });
  });

  it('a handoff is carried by the handoff animator, so it asks for nothing here', () => {
    expect(reactionFor({ type: 'handoff', fromId: 'a', toId: 'b' }, ctx())).toBeNull();
  });

  it('an agent that is not in the office gets no reaction', () => {
    expect(
      reactionFor({ type: 'message', agentId: 'gone', text: 'hello there you' }, ctx()),
    ).toBeNull();
    expect(reactionFor({ type: 'allow', agentId: 'gone' }, ctx())).toBeNull();
    expect(reactionFor({ type: 'deny', agentId: 'gone' }, ctx())).toBeNull();
  });

  it('with reduced motion nothing walks: a wave instead of a visit, a thumbs-up instead of a pin', () => {
    expect(
      reactionFor({ type: 'message', agentId: 'a', text: 'Please fix the login page' }, ctx(true)),
    ).toEqual({ kind: 'gesture', gesture: 'wave', towardId: 'a' });
    expect(reactionFor({ type: 'workflow', workflowId: 'w1' }, ctx(true))).toEqual({
      kind: 'gesture',
      gesture: 'thumbsUp',
      towardId: null,
    });
  });
});

const visit = (agentId: string, text = 'hello there'): Reaction => ({
  kind: 'visit',
  agentId,
  text,
});
const gesture = (g: 'wave' | 'thumbsUp' | 'hold' | 'clap', towardId: string | null): Reaction => ({
  kind: 'gesture',
  gesture: g,
  towardId,
});

describe('OwnerReactionQueue', () => {
  it('plays reactions in the order they came', () => {
    const q = new OwnerReactionQueue();
    q.push(visit('a'), idle);
    q.push(visit('b'), idle);
    expect(q.length).toBe(2);
    expect(q.take()).toEqual(visit('a'));
    expect(q.peek()).toEqual(visit('b'));
    expect(q.take()).toEqual(visit('b'));
    expect(q.take()).toBeNull();
  });

  it('a message that arrives while the avatar is already walking becomes a wave, not a second walk', () => {
    const q = new OwnerReactionQueue();
    q.push(visit('b'), walking);
    expect(q.take()).toEqual(gesture('wave', 'b'));
    q.push({ kind: 'pin', workflowId: 'w' }, walking);
    expect(q.take()).toEqual(gesture('thumbsUp', null));
  });

  it('two messages to the same agent merge into one visit with the later words', () => {
    const q = new OwnerReactionQueue();
    q.push(visit('a', 'first words'), idle);
    q.push(visit('b'), idle);
    q.push(visit('a', 'second words'), idle);
    expect(q.length).toBe(2);
    expect(q.take()).toEqual(visit('a', 'second words'));
  });

  it('a full trips queue turns the next trip into a wave', () => {
    const q = new OwnerReactionQueue();
    for (const id of ['a', 'b', 'c']) q.push(visit(id), idle);
    expect(q.length).toBe(MAX_QUEUED_TRIPS);
    q.push(visit('d'), idle);
    expect(q.length).toBe(MAX_QUEUED_TRIPS + 1);
    q.take();
    q.take();
    q.take();
    expect(q.take()).toEqual(gesture('wave', 'd'));
  });

  it('the same gesture toward the same agent twice in a row is one gesture', () => {
    const q = new OwnerReactionQueue();
    q.push(gesture('thumbsUp', 'a'), idle);
    q.push(gesture('thumbsUp', 'a'), idle);
    expect(q.length).toBe(1);
    q.push(gesture('thumbsUp', 'b'), idle);
    expect(q.length).toBe(2);
  });

  it('keeps only the newest few gestures, and never lets gestures push out trips', () => {
    const q = new OwnerReactionQueue();
    q.push(visit('a'), idle);
    for (const id of ['a', 'b', 'c', 'd', 'e']) q.push(gesture('thumbsUp', id), idle);
    const all: Reaction[] = [];
    for (let r = q.take(); r; r = q.take()) all.push(r);
    expect(all.filter((r) => r.kind === 'visit')).toHaveLength(1);
    const gestures = all.filter((r) => r.kind === 'gesture');
    expect(gestures).toHaveLength(MAX_QUEUED_GESTURES);
    expect(gestures.map((g) => (g as { towardId: string }).towardId)).toEqual(['d', 'e']);
  });

  it('clear empties it', () => {
    const q = new OwnerReactionQueue();
    q.push(visit('a'), idle);
    q.clear();
    expect(q.length).toBe(0);
    expect(q.peek()).toBeNull();
  });
});
