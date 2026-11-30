import { useEffect, useRef, useState } from 'react';
import { SETTINGS_TOPICS, scrollToSettingsTopic } from './settingsTopics';

export function SettingsJump() {
  const ref = useRef<HTMLElement>(null);
  const [titles, setTitles] = useState<string[]>([]);
  useEffect(() => {
    // after the sections have drawn
    const timer = window.setTimeout(() => {
      const modal = ref.current?.closest('.settings-modal');
      if (!modal) return;
      const present = new Set(
        [...modal.querySelectorAll('.setting-title')].map((h) => h.textContent?.trim() ?? ''),
      );
      setTitles(SETTINGS_TOPICS.map((t) => t.title).filter((t) => present.has(t)));
    }, 50);
    return () => window.clearTimeout(timer);
  }, []);
  // A mouse wheel over the row scrolls it sideways (its scrollbar is hidden at rest)
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.deltaY === 0) return;
      const room = row.scrollWidth - row.clientWidth;
      if (room <= 0) return;
      const next = Math.min(Math.max(row.scrollLeft + e.deltaY, 0), room);
      if (next === row.scrollLeft) return;
      e.preventDefault();
      row.scrollLeft = next;
    };
    row.addEventListener('wheel', onWheel, { passive: false });
    return () => row.removeEventListener('wheel', onWheel);
  }, []);
  return (
    <nav
      className="settings-jump"
      ref={ref}
      aria-label="Jump to a section"
      data-testid="settings-jump"
    >
      {titles.map((title) => (
        <button
          key={title}
          type="button"
          className="ghost compact settings-jump-chip"
          onClick={() => scrollToSettingsTopic(title)}
        >
          {title}
        </button>
      ))}
    </nav>
  );
}
