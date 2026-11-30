import { useEffect, useRef } from 'react';
import { formatBeans } from './format';
import { Roller } from './rollup';
import { prefersReducedMotion } from '../theme/theme';

export function RollingCount({ value, className }: { value: number | null; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const roller = useRef<Roller | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || value === null) return;
    const now = performance.now();
    if (!roller.current) {
      // The first value is shown at once: the count never rolls up from 0 when the window opens.
      roller.current = new Roller(value);
      el.textContent = formatBeans(value);
      return;
    }
    const r = roller.current;
    r.setTarget(value, now, prefersReducedMotion());
    el.textContent = formatBeans(r.value(now));
    let raf = 0;
    const step = (): void => {
      const t = performance.now();
      el.textContent = formatBeans(r.value(t));
      if (r.isRolling(t)) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span ref={ref} className={className} aria-hidden="true" />;
}
