import { describe, expect, it } from 'vitest';
import {
  AmbienceController,
  PREVIEW_HOUR,
  PREVIEW_SECONDS,
  PREVIEW_SOURCES,
} from './AmbienceController';
import type { AmbientSource } from './ambientSources';
import { fakeContext, FakeNode } from './fakeAudio.testutil';
import { mulberry32 } from './rng';

function setup(running = true) {
  const context = fakeContext(8000);
  context.state = running ? 'running' : 'suspended';
  let nowMs = 0;
  let hour = 9;
  let published: readonly AmbientSource[] = [];
  const idleQueue: (() => void)[] = [];
  const runningListeners = new Set<() => void>();
  const subscribers = new Set<(s: readonly AmbientSource[]) => void>();
  const traces: string[] = [];
  const host = {
    ctx: context.ctx,
    input: new FakeNode('input') as unknown as AudioNode,
    get isRunning() {
      return context.state === 'running';
    },
    onRunning: (l: () => void) => {
      runningListeners.add(l);
      return () => runningListeners.delete(l);
    },
  };
  const controller = new AmbienceController({
    host,
    hour: () => hour,
    now: () => nowMs,
    rng: mulberry32(5),
    idle: (cb) => idleQueue.push(cb),
    subscribe: (listener) => {
      subscribers.add(listener);
      listener(published);
      return () => subscribers.delete(listener);
    },
    trace: (m) => traces.push(m),
  });
  const publish = (sources: AmbientSource[]) => {
    published = sources;
    for (const s of subscribers) s(sources);
  };
  // Tick every 200 ms for `seconds`, advancing the fake clocks.
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / 0.2); i++) {
      nowMs += 200;
      context.time += 0.2;
      controller.tick();
    }
  };
  const drainIdle = () => {
    while (idleQueue.length) idleQueue.shift()!();
  };
  return {
    controller,
    context,
    publish,
    run,
    drainIdle,
    idleQueue,
    traces,
    subscribers,
    runningListeners,
    setHour: (h: number) => (hour = h),
    advance: (ms: number) => (nowMs += ms),
  };
}

const beds = (c: AmbienceController) => c.stats()?.beds.slice().sort() ?? [];

describe('before there is anything to do', () => {
  it('makes nothing while the context is suspended (the first click has not happened)', () => {
    const t = setup(false);
    t.controller.setAllowed(true);
    t.publish([{ kind: 'waterfall', level: 1, pan: 0 }]);
    t.run(5);
    expect(t.controller.stats()).toBeNull();
    expect(t.context.nodes).toHaveLength(0);
    t.context.state = 'running';
    for (const l of t.runningListeners) l();
    t.run(2);
    expect(beds(t.controller)).toContain('waterfall');
  });

  it('makes nothing while the layer is not allowed (muted, off, desk mode, hidden)', () => {
    const t = setup();
    t.publish([{ kind: 'waterfall', level: 1, pan: 0 }]);
    t.run(5);
    expect(t.controller.stats()).toBeNull();
    t.controller.setAllowed(true);
    t.run(1);
    expect(beds(t.controller)).toContain('waterfall');
  });

  it('does no work at all once everything is off and let go', () => {
    const t = setup();
    t.controller.setAllowed(true);
    t.publish([{ kind: 'stream', level: 1, pan: 0 }]);
    t.run(6);
    t.controller.setAllowed(false);
    t.run(10);
    expect(beds(t.controller)).toEqual([]);
    const count = t.context.nodes.length;
    const events = t.context.nodes.reduce(
      (n, node) => n + Object.values(node.params).reduce((m, p) => m + p.events.length, 0),
      0,
    );
    t.run(20);
    expect(t.context.nodes.length).toBe(count);
    expect(
      t.context.nodes.reduce(
        (n, node) => n + Object.values(node.params).reduce((m, p) => m + p.events.length, 0),
        0,
      ),
    ).toBe(events);
  });
});

describe('what it plays', () => {
  it("follows the scene's sources as they come and go", () => {
    const t = setup();
    t.controller.setAllowed(true);
    t.publish([{ kind: 'waterfall', level: 1, pan: -0.3 }]);
    t.run(3);
    expect(beds(t.controller)).toContain('waterfall');
    t.publish([{ kind: 'fire', level: 1, pan: 0 }]);
    t.run(30);
    expect(beds(t.controller)).toContain('fire');
    expect(beds(t.controller)).not.toContain('waterfall');
  });

  it('uses the clock the app gives it: birds by day, crickets by night, with the fallback', () => {
    const day = setup();
    day.controller.setAllowed(true);
    day.setHour(10);
    day.run(8);
    expect(beds(day.controller)).toEqual(['birds', 'room']);
    const night = setup();
    night.controller.setAllowed(true);
    night.setHour(23);
    night.run(8);
    expect(beds(night.controller)).toEqual(['night-insects', 'room']);
  });

  it('makes the noise buffers one per idle moment, not all at once', () => {
    const t = setup();
    t.controller.setAllowed(true);
    t.run(0.2);
    expect(t.idleQueue.length).toBe(1);
    t.drainIdle(); // each step schedules the next
    expect(t.controller.stats()!.bufferBytes).toBeGreaterThan(0);
  });

  it('traces which beds are playing, once per change', () => {
    const t = setup();
    t.controller.setAllowed(true);
    t.publish([{ kind: 'waterfall', level: 1, pan: 0 }]);
    t.run(3);
    t.run(3);
    const lines = t.traces.filter((m) => m.startsWith('ambience beds'));
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(new Set(lines).size).toBe(lines.length);
  });
});

describe('the preview', () => {
  it('is refused while sound is muted or the volume is zero', () => {
    const t = setup();
    expect(t.controller.preview()).toBe(false);
    t.controller.setPreviewAllowed(true);
    expect(t.controller.preview()).toBe(true);
    t.controller.setPreviewAllowed(false);
    t.advance(PREVIEW_SECONDS * 1000 + 1);
    expect(t.controller.preview()).toBe(false);
  });

  it('plays a waterfall with birds for about eleven seconds even when the layer is switched off, then ends by itself', () => {
    const t = setup();
    t.controller.setAllowed(false);
    t.controller.setPreviewAllowed(true);
    t.publish([{ kind: 'fire', level: 1, pan: 0 }]);
    expect(t.controller.preview()).toBe(true);
    expect(t.controller.previewing).toBe(true);
    t.run(4);
    expect(beds(t.controller)).toEqual(expect.arrayContaining(['waterfall', 'birds']));
    expect(beds(t.controller)).not.toContain('fire');
    // a morning scene, whatever the real hour is
    expect(PREVIEW_HOUR).toBeGreaterThan(6);
    expect(PREVIEW_HOUR).toBeLessThan(11);
    expect(PREVIEW_SOURCES.some((s) => s.kind === 'birds')).toBe(true);
    t.run(PREVIEW_SECONDS + 15);
    expect(t.controller.previewing).toBe(false);
    expect(beds(t.controller)).toEqual([]);
  });

  it('comes in faster than the scene does (a few seconds to be heard)', () => {
    const t = setup();
    t.controller.setPreviewAllowed(true);
    t.controller.preview();
    t.run(2.5);
    expect(beds(t.controller)).toContain('waterfall');
  });
});

describe('time', () => {
  it('a throttled timer (a long gap between ticks) cannot make a bed jump to full', () => {
    const t = setup();
    t.controller.setAllowed(true);
    t.publish([{ kind: 'waterfall', level: 1, pan: 0 }]);
    t.run(0.2);
    // one tick after a minute of silence
    t.advance(60_000);
    t.context.time += 60;
    t.controller.tick();
    const level = t.context
      .all('gain')
      .find((g) => g.gain.events.some((e) => e.kind === 'target' && (e.value ?? 0) > 0));
    expect(level).toBeDefined();
    const calibrated = Math.pow(10, -18.4 / 20);
    expect(level!.gain.lastTarget!).toBeLessThan(0.95 * calibrated); // one 3 s step of an exponential glide: about 81 %
  });
});

describe('stopping', () => {
  it('lets go of the subscription, the running listener and every node', () => {
    const t = setup();
    t.controller.setAllowed(true);
    t.publish([{ kind: 'stream', level: 1, pan: 0 }]);
    t.run(5);
    expect(t.subscribers.size).toBe(1);
    t.controller.stop();
    expect(t.subscribers.size).toBe(0);
    expect(t.runningListeners.size).toBe(0);
    t.run(5); // ticking a stopped controller does nothing
    expect(t.controller.preview()).toBe(false);
    for (const n of t.context.nodes)
      if (n.kind !== 'destination') expect(n.disconnected).toBe(true);
  });
});
