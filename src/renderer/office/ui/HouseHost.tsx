import { lazy, Suspense, useEffect, useState } from 'react';
import type { ViewMode } from '@shared/home/ipc';
import { HOUSE_ENABLED } from '@shared/features';
// The house is a third of the office bundle
const loadHouse = () => import('../../house/HouseApp');
const HouseApp = lazy(() => loadHouse().then((m) => ({ default: m.HouseApp })));
const PREFETCH_AFTER_MS = 4000;

export function HouseHost({ viewMode }: { viewMode: ViewMode }) {
  // Not mounted until the house is first shown
  const [shown, setShown] = useState(viewMode === 'house');
  useEffect(() => {
    if (!HOUSE_ENABLED) return;
    const timer = window.setTimeout(() => void loadHouse(), PREFETCH_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!HOUSE_ENABLED) return null;
  if (!shown && viewMode === 'house') setShown(true);
  if (!shown) return null;
  return (
    <Suspense fallback={null}>
      <HouseApp visible={viewMode === 'house'} />
    </Suspense>
  );
}
