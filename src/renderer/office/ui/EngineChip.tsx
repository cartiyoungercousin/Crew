import type { AdapterKind, EffortLevel } from '@shared/agent';
import { effectiveEffort, effortName } from '@shared/chatOptions';
import { ENGINE_INFO, engineOf, engineShort, type EngineKind } from '@shared/engines';
import { modelChipParts, modelDescription, modelNamesEngine } from '@shared/models';
import { tip } from '../../shared/theme/TooltipHost';

export function EngineChip({
  config,
  model,
  used,
  effort,
}: {
  config: { adapter: AdapterKind; external?: { engine?: EngineKind } | undefined };
  model?: string | null;
  used?: string | null;
  // The chosen effort, named in the tooltip.
  effort?: EffortLevel | null;
}) {
  const engine = engineOf(config);
  const short = engineShort(config);
  if (!short) return null;
  const level = effort ? effectiveEffort(config.adapter, effort) : null;
  const chosen = model ?? null;
  const parts = chosen || used ? modelChipParts(chosen, used, { short: true }) : null;
  // nothing chosen: name what it ran on; nothing chosen and nothing run yet: just the engine
  const main = parts ? (chosen ? parts.main : (parts.used ?? parts.main)) : null;
  const ran = chosen && parts?.used ? parts.used : null;
  const ids = engine
    ? `${modelDescription(chosen, ENGINE_INFO[engine].label)}${used && used !== chosen ? `; last turn ran on ${modelDescription(used, ENGINE_INFO[engine].label)}` : ''}`
    : '';
  const words = engine
    ? `${ENGINE_INFO[engine].label} (${ENGINE_INFO[engine].maker}) · ${ids}${level ? ` · ${effortName(level)} effort` : ''}. ${ENGINE_INFO[engine].approvalsInCrew ? 'Crew can hold its steps for your yes.' : 'Approvals happen in the tool itself, not in Crew.'}`
    : 'Practice agent: scripted, no AI.';
  return (
    <span
      className="engine-chip"
      data-engine={engine ?? 'mock'}
      data-testid="engine-chip"
      {...tip(words)}
    >
      {/* "Sonnet 5.5" already says Claude: the engine's word is left to the tooltip and the chip's colour */}
      {main && modelNamesEngine(engine, main) ? null : short}
      {main ? (
        <span className="engine-chip-model" data-testid="engine-chip-model">
          {modelNamesEngine(engine, main) ? main : ` · ${main}`}
        </span>
      ) : null}
      {ran ? (
        <span className="engine-chip-model engine-chip-ran" data-testid="engine-chip-ran">
          {' '}
          (ran {ran})
        </span>
      ) : null}
    </span>
  );
}
