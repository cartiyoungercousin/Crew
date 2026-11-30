import { describe, expect, it, vi } from 'vitest';
import { fakeContext, type FakeNode } from './ambience/fakeAudio.testutil';
import { AudioEngine } from './AudioEngine';

const node = (n: AudioNode) => n as unknown as FakeNode;

describe('the output peak catcher', () => {
  it('is in the graph once, between the master and the fade, so the whole mix goes through it', () => {
    const context = fakeContext();
    const engine = new AudioEngine(context.ctx as unknown as AudioContext);
    const catchers = context.all('compressor');
    expect(catchers).toHaveLength(1);
    const catcher = catchers[0]!;
    expect(node(engine.musicDuck).outputs.map((o) => o.node)).toEqual([engine.master]);
    expect(node(engine.master).outputs.map((o) => o.node)).toEqual([catcher]);
    expect(catcher.outputs.map((o) => o.node)).toEqual([
      (engine as unknown as { fade: AudioNode }).fade,
    ]);
    expect(node(engine.sfxDuck).outputs.map((o) => o.node)).toEqual([engine.master]);
    expect(node(engine.ambienceDuck).outputs.map((o) => o.node)).toEqual([engine.master]);
  });

  it('is disconnected when the engine is disposed, and the context listener is removed', () => {
    const context = fakeContext();
    const engine = new AudioEngine(context.ctx as unknown as AudioContext);
    expect(context.listenerCount('statechange')).toBe(1);
    engine.dispose();
    expect(context.all('compressor')[0]!.disconnected).toBe(true);
    expect(context.listenerCount('statechange')).toBe(0);
  });

  it('leaves mute, the fade and the duck on their own gains', () => {
    const context = fakeContext();
    const engine = new AudioEngine(context.ctx as unknown as AudioContext);
    engine.setLevels({ master: 1, music: 1, sfx: 1, voice: 1, ambience: 1, muted: true });
    expect(node(engine.master).gain.lastTarget).toBe(0);
    engine.setFaded(true);
    expect(node(engine.fade).gain.lastTarget).toBe(0);
    engine.setAttentive(true);
    expect(node(engine.musicDuck).gain.lastTarget).toBeLessThan(1);
  });
});

describe('recovering a context the system suspended', () => {
  it('resumes it by itself, and asks for the next click when the browser refuses', async () => {
    const context = fakeContext();
    const resume = vi.fn(() => Promise.resolve());
    (context as unknown as { resume: typeof resume }).resume = resume;
    const engine = new AudioEngine(context.ctx as unknown as AudioContext);
    const install = vi.spyOn(engine, 'installGestureResume').mockImplementation(() => undefined);
    context.state = 'suspended';
    context.emit('statechange');
    await Promise.resolve();
    await Promise.resolve();
    expect(resume).toHaveBeenCalled();
    expect(install).toHaveBeenCalled();
  });

  it('does nothing once disposed', async () => {
    const context = fakeContext();
    const resume = vi.fn(() => Promise.resolve());
    (context as unknown as { resume: typeof resume }).resume = resume;
    const engine = new AudioEngine(context.ctx as unknown as AudioContext);
    engine.dispose();
    context.state = 'suspended';
    context.emit('statechange');
    await Promise.resolve();
    expect(resume).not.toHaveBeenCalled();
  });
});
