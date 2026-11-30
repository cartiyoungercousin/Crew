/// <reference types="vite/client" />

import type { CrewApi } from '@shared/ipc';

// Tells TypeScript about the API our preload script puts on `window`
declare global {
  interface Window {
    crew: CrewApi;
  }
}
