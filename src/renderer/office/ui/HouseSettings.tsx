import { useEffect, useRef, useState } from 'react';
import { HOUSE_FOV_RANGE, HOUSE_SENSITIVITY_RANGE } from '@shared/settings';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';

const SAVE_EVERY_MS = 120;

// A slider that moves at once while dragging and saves at most about 8 times a second.
function HouseSlider({
  settingKey,
  label,
  min,
  max,
  step,
  format,
}: {
  settingKey: 'house.fov' | 'house.mouseSensitivity';
  label: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}) {
  const [saved, save] = useSetting(settingKey);
  const [local, setLocal] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  const pending = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const value = local ?? saved;
  const commit = (v: number) => {
    pending.current = v;
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (pending.current !== null) save(pending.current);
      pending.current = null;
      setLocal(null);
    }, SAVE_EVERY_MS);
  };

  const id = `house-${settingKey}`;
  return (
    <div className="au-row">
      <label htmlFor={id} className="setting-label">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          setLocal(v);
          commit(v);
        }}
      />
      <output htmlFor={id}>{format(value)}</output>
    </div>
  );
}

export function HouseSettings() {
  const [invertY, setInvertY] = useSetting('house.invertY');
  const [headBob, setHeadBob] = useSetting('house.headBob');
  const [prankBack, setPrankBack] = useSetting('house.botsPrankBack');
  return (
    <section className="setting-block au-settings" data-testid="house-settings-section">
      <h3 className="setting-title">Crew House</h3>
      <HouseSlider
        settingKey="house.fov"
        label="Field of view"
        min={HOUSE_FOV_RANGE.min}
        max={HOUSE_FOV_RANGE.max}
        step={1}
        format={(v) => `${Math.round(v)}°`}
      />
      <HouseSlider
        settingKey="house.mouseSensitivity"
        label="Mouse look"
        min={HOUSE_SENSITIVITY_RANGE.min}
        max={HOUSE_SENSITIVITY_RANGE.max}
        step={0.05}
        format={(v) => `${v.toFixed(2)}x`}
      />
      <label
        className="switch-row"
        {...tip('Push the mouse up to look down, like a flight stick.', { side: 'left' })}
      >
        <span>
          <strong>Invert vertical look</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={invertY}
          onChange={(e) => setInvertY(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip('A small sway of the view while you walk. Off with reduced motion.', {
          side: 'left',
        })}
      >
        <span>
          <strong>Head bob</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={headBob}
          onChange={(e) => setHeadBob(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip(
          'While you are in the office a bot may spray a stencil on your fence. Repairing it costs 20 Beans (you are asked first); or leave it and it fades in a day. Off by default.',
          { side: 'left' },
        )}
      >
        <span>
          <strong>Bots can prank you back</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={prankBack}
          onChange={(e) => setPrankBack(e.target.checked)}
        />
      </label>
    </section>
  );
}
