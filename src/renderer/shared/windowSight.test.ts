import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Closing the office window hides it to the tray, and its page is not told (background throttling
// is off)

interface Param {
  value: number;
  setTargetAtTime: (v: number) => void;
}
const gains: Param[] = [];
let stopped = 0;
function fakeNode(): unknown {
  const params = new Map<string, Param>();
  return new Proxy(
    {},
    {
      get: (_t, key: string) => {
        if (key === 'stop') return () => void stopped++;
        if (['connect', 'disconnect', 'start'].includes(key)) return () => undefined;
        if (!params.has(key)) {
          const p: Param & Record<string, unknown> = {
            value: 1,
            setTargetAtTime: (v) => (p.value = v),
            setValueAtTime: () => undefined,
            linearRampToValueAtTime: () => undefined,
            exponentialRampToValueAtTime: () => undefined,
          };
          params.set(key, p);
        }
        return params.get(key);
      },
      set: () => true,
    },
  );
}
class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  createGain(): { gain: Param } {
    const node = fakeNode() as { gain: Param };
    gains.push(node.gain);
    return node;
  }
  createBiquadFilter = fakeNode;
  createOscillator = fakeNode;
  createBufferSource = fakeNode;
  createBuffer = () => ({ getChannelData: () => new Float32Array(200) });
  close = () => Promise.resolve();
}

let say: (state: { officeHidden: boolean; officeClosed?: boolean }) => void = () => undefined;

beforeAll(() => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  vi.stubGlobal('window', {
    setTimeout,
    setInterval,
    clearInterval,
    crew: {
      onStateChanged: (cb: typeof say) => {
        say = cb;
        return () => undefined;
      },
      getState: () => new Promise(() => undefined),
    },
  });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the house while its window is closed to the tray', () => {
  it('silences the record player and a running tap without waiting for a frame, and they come back', async () => {
    const { RecordSound } = await import('../house/interior/recordSound');
    const { WaterSound } = await import('../house/interior/fixtures');
    for (const sound of [new RecordSound(), new WaterSound()]) {
      const at = gains.length;
      sound.start();
      const out = gains[at]!;
      sound.setNearness(1);
      expect(out.value).toBeGreaterThan(0);
      say({ officeHidden: true, officeClosed: true });
      expect(out.value).toBe(0);
      say({ officeHidden: false, officeClosed: false });
      sound.setNearness(1);
      expect(out.value).toBeGreaterThan(0);
      say({ officeHidden: true, officeClosed: false }); // minimised: plays on, like the office's music
      sound.setNearness(1);
      expect(out.value).toBeGreaterThan(0);
      sound.dispose();
    }
  });

  it('silences the jukebox and stops the gadgets that hum', async () => {
    const { GadgetMusic } = await import('../house/gadgets/gadgetMusic');
    const { GadgetSfx } = await import('../house/gadgets/gadgetSfx');
    say({ officeHidden: false, officeClosed: false });
    const music = new GadgetMusic();
    const at = gains.length;
    music.play('lofi');
    const out = gains[at]!;
    expect(out.value).toBeGreaterThan(0);
    const sfx = new GadgetSfx();
    sfx.loop('fryer', 'sizzle', 1);
    const before = stopped;
    say({ officeHidden: true, officeClosed: true });
    vi.advanceTimersByTime(250);
    expect(out.value).toBe(0);
    expect(stopped).toBeGreaterThan(before);
    music.dispose();
    sfx.dispose();
  });
});

describe('what waits for the owner to look (a new rank)', () => {
  it('knows a minimised or closed window from one on screen, and says when it is back', async () => {
    const { onWindowShown, windowHidden } = await import('./windowSight');
    say({ officeHidden: false, officeClosed: false });
    expect(windowHidden()).toBe(false);
    const shown = vi.fn();
    const off = onWindowShown(shown);
    say({ officeHidden: true, officeClosed: false }); // minimised
    expect(windowHidden()).toBe(true);
    say({ officeHidden: true, officeClosed: true }); // then to the tray
    expect(shown).not.toHaveBeenCalled();
    say({ officeHidden: false, officeClosed: false });
    expect(shown).toHaveBeenCalledTimes(1);
    off();
  });

  it('the rank-up card asks that, not the page (which is told nothing when its window hides)', () => {
    const text = readFileSync(join(__dirname, '../office/ui/beans/RankMoments.tsx'), 'utf8');
    expect(text).toContain('if (windowHidden()) waiting');
    expect(text).not.toContain('visibilityState');
  });
});

describe('leaving the house for the office view', () => {
  it('turns the record player and the taps down (the house draws no more frames to do it)', async () => {
    const { Interior } = await import('../house/interior/Interior');
    const sound = { setQuiet: vi.fn() };
    const waterSound = { setNearness: vi.fn() };
    Interior.prototype.hush.call({ sound, waterSound } as never, true, true);
    expect(sound.setQuiet).toHaveBeenCalledWith(true);
    expect(waterSound.setNearness).toHaveBeenCalledWith(0);
    const controller = readFileSync(join(__dirname, '../house/HouseController.ts'), 'utf8');
    const setVisible = controller.slice(controller.indexOf('  setVisible(visible: boolean)'));
    expect(setVisible.slice(0, setVisible.indexOf('\n  }'))).toContain('this.syncShown()');
  });
});
