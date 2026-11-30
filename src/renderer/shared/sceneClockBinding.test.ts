import { afterEach, describe, expect, it, vi } from 'vitest';
import { SETTING_DEFAULTS, type SettingsValues } from '@shared/settings';

async function boot(overrides: Partial<SettingsValues>, osReduced = false) {
  vi.resetModules();
  // 22:00, well away from golden hour (at 17:30 there would be nothing to drift)
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 3, 22, 0));
  const settings: SettingsValues = { ...SETTING_DEFAULTS, ...overrides };
  const setSetting = vi.fn(async (key: keyof SettingsValues, value: unknown) => {
    (settings as unknown as Record<string, unknown>)[key] = value;
    return { ok: true as const };
  });
  vi.stubGlobal('window', {
    crew: {
      getSettings: async () => ({ ...settings }),
      setSetting,
      onSettingsChanged: () => () => undefined,
    },
    matchMedia: () => ({ matches: osReduced }),
  });
  vi.stubGlobal('localStorage', { getItem: () => null });
  const { bindSceneClock } = await import('./sceneClockBinding');
  const { sceneClock } = await import('../office/scene/style/sceneClock');
  bindSceneClock();
  // let getSettings resolve
  await new Promise((r) => setTimeout(r, 0));
  return { sceneClock, setSetting, settings };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the scene clock binding (first-run detection)', () => {
  it('starts the golden intro on a first launch that follows the clock', async () => {
    const { sceneClock, setSetting } = await boot({});
    expect(sceneClock.skyMode).toBe('clock');
    expect(sceneClock.drifting).toBe(true);
    expect(sceneClock.plan?.fromHour).toBe(17.5);
    // not marked as seen until it has played out
    expect(setSetting).not.toHaveBeenCalled();
  });

  it('opens at the real time once the intro has been seen', async () => {
    const { sceneClock, setSetting } = await boot({ 'scene.goldenIntroSeen': true });
    expect(sceneClock.drifting).toBe(false);
    expect(setSetting).not.toHaveBeenCalled();
  });

  it('skips it with reduced motion (the setting or the computer) and remembers that', async () => {
    const a = await boot({ 'ui.reducedMotion': 'on' });
    expect(a.sceneClock.drifting).toBe(false);
    expect(a.setSetting).toHaveBeenCalledWith('scene.goldenIntroSeen', true);
    const b = await boot({}, true);
    expect(b.sceneClock.drifting).toBe(false);
    expect(b.setSetting).toHaveBeenCalledWith('scene.goldenIntroSeen', true);
  });

  it('follows a fixed sky and never plays the intro there', async () => {
    const { sceneClock } = await boot({ 'scene.sky': 'night' });
    expect(sceneClock.skyMode).toBe('night');
    expect(sceneClock.hour()).toBe(22);
    expect(sceneClock.drifting).toBe(false);
  });

  it('marks the intro as seen when the owner picks a sky by hand mid-way', async () => {
    const { sceneClock, setSetting } = await boot({});
    sceneClock.setMode('golden');
    expect(setSetting).toHaveBeenCalledWith('scene.goldenIntroSeen', true);
  });
});
