import { AmbienceEngine } from './AmbienceEngine';
import { floatsToBase64, renderScenario } from './offlineRender';
import { ALL_SCENARIOS } from './scenarios';

(globalThis as unknown as Record<string, unknown>)['__ambRender'] = {
  scenarios: ALL_SCENARIOS,
  AmbienceEngine,
  async run(name: string, sampleRate = 44100, seed = 1) {
    const scenario = ALL_SCENARIOS.find((s) => s.name === name);
    if (!scenario) throw new Error(`no scenario ${name}`);
    const r = await renderScenario({ ...scenario, sampleRate, seed });
    return {
      name: r.name,
      sampleRate: r.sampleRate,
      frames: r.left.length,
      stats: r.stats,
      renderMs: Math.round(r.renderMs),
      left: floatsToBase64(r.left),
      right: floatsToBase64(r.right),
    };
  },
};
