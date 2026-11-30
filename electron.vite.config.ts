import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

// "@shared/..." imports work in main, preload and renderer.
const alias = { '@shared': resolve(__dirname, 'src/shared') };

// The HTML files ship a strict Content-Security-Policy
const relaxCspInDev: Plugin = {
  name: 'crew-relax-csp-in-dev',
  apply: 'serve',
  transformIndexHtml: (html) =>
    html.replace(
      /(http-equiv="Content-Security-Policy"\s+content=")[^"]*(")/,
      `$1default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; ` +
        `img-src 'self' data: blob: crew-asset: crew-deliverable:; media-src 'self' blob: crew-asset: crew-deliverable: crew-music:; ` +
        `frame-src crew-deliverable:; ` +
        `connect-src 'self' blob: crew-asset: ws://localhost:* http://localhost:*; font-src 'self' data:; ` +
        `object-src 'none'; base-uri 'none'; form-action 'none'$2`,
    ),
};


export default defineConfig({
  // Dependencies (like better-sqlite3) are left external automatically, not bundled.
  main: {
    resolve: { alias },
    build: {
      // tweetnacl (multiplayer sealing) is pure JavaScript
      externalizeDeps: { exclude: ['tweetnacl'] },
      rollupOptions: {
        // Two entries in one build
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'hook/crewHook': resolve(__dirname, 'src/hook/main.ts'),
          // The observation-only InstructionsLoaded hook (a "read CLAUDE.md" badge); off unless
          // CREW_INSTRUCTIONS_HOOK=1.
          'hook/instructionsHook': resolve(__dirname, 'src/hook/instructionsMain.ts'),
          'hook/externalHook': resolve(__dirname, 'src/hook/externalMain.ts'),
        },
      },
    },
  },
  preload: {
    resolve: { alias },
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias },
    plugins: [react(), relaxCspInDev],
    build: {
      rollupOptions: {
        // Four pages: the office window, the desk-mode overlay, the quick-chat bar and Professional
        // mode's status strip.
        input: {
          office: resolve(__dirname, 'src/renderer/office/index.html'),
          overlay: resolve(__dirname, 'src/renderer/overlay/index.html'),
          quickchat: resolve(__dirname, 'src/renderer/quickchat/index.html'),
          strip: resolve(__dirname, 'src/renderer/strip/index.html'),
        },
      },
    },
  },
});
