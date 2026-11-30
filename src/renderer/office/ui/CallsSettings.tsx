import {
  CALL_CATEGORIES,
  CATEGORY_LABEL,
  CATEGORY_SETTING,
  type CallCategory,
} from '@shared/calls';
import { CALL_FAILURE_RANGE, CALL_MINUTES_RANGE } from '@shared/settings';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { Select } from './Select';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number): string => `${String(h).padStart(2, '0')}:00`;

type NumberKey = 'calls.dangerApprovalMinutes' | 'calls.approvalMinutes' | 'calls.toolFailureCount';

/** The number that goes with a category, if it has one */
const THRESHOLD: Partial<
  Record<CallCategory, { key: NumberKey; min: number; max: number; unit: string; label: string }>
> = {
  dangerApproval: {
    key: 'calls.dangerApprovalMinutes',
    ...CALL_MINUTES_RANGE,
    unit: 'min',
    label: 'Minutes a risky approval may wait',
  },
  slowApproval: {
    key: 'calls.approvalMinutes',
    ...CALL_MINUTES_RANGE,
    unit: 'min',
    label: 'Minutes an approval may wait',
  },
  toolFailures: {
    key: 'calls.toolFailureCount',
    ...CALL_FAILURE_RANGE,
    unit: 'in a row',
    label: 'Failures in a row',
  },
};

type ThresholdSpec = NonNullable<(typeof THRESHOLD)[CallCategory]>;

function Threshold({ spec }: { spec: ThresholdSpec }) {
  const [value, setValue] = useSetting(spec.key);
  return (
    <span className="setting-inline">
      <input
        type="number"
        min={spec.min}
        max={spec.max}
        step={1}
        value={value}
        aria-label={spec.label}
        style={{ width: 64 }}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n) && n >= spec.min && n <= spec.max) setValue(n);
        }}
      />
      <span className="setting-label">{spec.unit}</span>
    </span>
  );
}

function CategoryRow({ category }: { category: CallCategory }) {
  const [on, setOn] = useSetting(CATEGORY_SETTING[category]);
  const threshold = THRESHOLD[category];
  const label = CATEGORY_LABEL[category];
  return (
    <div className="setting-line" data-testid={`calls-row-${category}`}>
      <label className="switch-row" {...tip(label.help, { side: 'left' })}>
        <span>
          <strong>{label.title}</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
        />
      </label>
      {on && threshold && <Threshold spec={threshold} />}
    </div>
  );
}

export function CallsSettings() {
  const [dnd, setDnd] = useSetting('calls.dnd');
  const [start, setStart] = useSetting('calls.dndStart');
  const [end, setEnd] = useSetting('calls.dndEnd');
  const [allowCritical, setAllowCritical] = useSetting('calls.dndAllowCritical');
  const [os, setOs] = useSetting('calls.osNotifications');
  const [sound, setSound] = useSetting('calls.sound');

  return (
    <section className="setting-block" data-testid="calls-section">
      <h3 className="setting-title">Calls</h3>
      {CALL_CATEGORIES.map((category) => (
        <CategoryRow key={category} category={category} />
      ))}
      <label
        className="switch-row"
        {...tip(
          'A soft chirp a few times while a call rings. It follows the sound settings above.',
          {
            side: 'left',
          },
        )}
      >
        <span>
          <strong>Ring sound</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={sound}
          onChange={(e) => setSound(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip(
          'A system notification for critical calls. Clicking it answers the call. Local only.',
          {
            side: 'left',
          },
        )}
      >
        <span>
          <strong>System notification for critical calls</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={os}
          onChange={(e) => setOs(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip(
          'Between these hours only critical calls ring. Everything else is skipped, not saved for later.',
          {
            side: 'left',
          },
        )}
      >
        <span>
          <strong>Do not disturb</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={dnd}
          onChange={(e) => setDnd(e.target.checked)}
        />
      </label>
      {dnd && (
        <>
          <div className="setting-row">
            <span className="setting-label">From</span>
            <span className="setting-inline">
              <Select
                aria-label="Do not disturb start"
                value={start}
                onChange={(e) => setStart(Number(e.target.value))}
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </Select>
              <span className="setting-label">to</span>
              <Select
                aria-label="Do not disturb end"
                value={end}
                onChange={(e) => setEnd(Number(e.target.value))}
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </Select>
            </span>
          </div>
          <label
            className="switch-row"
            {...tip('A risky approval that has waited too long can still ring at night.', {
              side: 'left',
            })}
          >
            <span>
              <strong>Let critical calls through</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={allowCritical}
              onChange={(e) => setAllowCritical(e.target.checked)}
            />
          </label>
        </>
      )}
    </section>
  );
}
