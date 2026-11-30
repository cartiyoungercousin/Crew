import { useState, type CSSProperties } from 'react';
import { settledNumber, typedNumber } from './numberText';

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  'aria-label': string;
  style?: CSSProperties;
  onChange: (value: number) => void;
}

/** A number box that can be typed in */
export function NumberField({ value, min, max, onChange, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = typedNumber(e.target.value, min, max);
        if (n !== null) onChange(n);
      }}
      onBlur={() => {
        const n = draft === null ? null : settledNumber(draft, min, max);
        if (n !== null && n !== value) onChange(n);
        setDraft(null);
      }}
    />
  );
}
