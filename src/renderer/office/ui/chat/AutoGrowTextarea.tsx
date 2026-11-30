import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type Ref,
  type TextareaHTMLAttributes,
} from 'react';
import { boxHeight } from './composerModel';

interface Props extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> {
  within: string;
  ref?: Ref<HTMLTextAreaElement>;
}

export function AutoGrowTextarea({ within, ref, value, ...rest }: Props) {
  const inner = useRef<HTMLTextAreaElement | null>(null);

  const measure = useCallback(() => {
    const el = inner.current;
    if (!el) return;
    const panel = el.closest<HTMLElement>(within);
    const min = Number.parseFloat(getComputedStyle(el).minHeight) || 0;
    el.style.height = 'auto';
    const border = el.offsetHeight - el.clientHeight;
    const { height, scrolls } = boxHeight({
      contentHeight: el.scrollHeight + border,
      panelHeight: panel?.clientHeight ?? 640,
      min,
    });
    el.style.height = `${height}px`;
    el.style.overflowY = scrolls ? 'auto' : 'hidden';
  }, [within]);

  useLayoutEffect(measure, [value, measure]);

  // the surface itself changed size (the window, an expanded panel): the 40% moves with it
  useEffect(() => {
    const el = inner.current;
    const panel = el?.closest<HTMLElement>(within);
    if (!panel || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(panel);
    return () => observer.disconnect();
  }, [within, measure]);

  const setRef = useCallback(
    (el: HTMLTextAreaElement | null) => {
      inner.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );

  // rows=1: with its height left to "auto" a text box is two rows tall, which would be the least it
  // could measure
  return <textarea ref={setRef} rows={1} value={value} {...rest} />;
}
