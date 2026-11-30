# How the code is laid out

Crew is an Electron app: a main process, a few renderer windows, and a preload script between them. React for the UI, Three.js for the rooms, TypeScript everywhere.

The main process owns all the state. Windows are only views. A window asks for something through `window.crew` (defined in `src/preload`, typed in `src/shared/ipc.ts`), main does it, and the new state is pushed back out to every window. Nothing important lives in a renderer.

## src

- `src/main` is the main process. `agents/` starts the CLI tools and turns their output into events. `approvals/` is the local server that answers "may this tool run?". `external/` follows Claude Code sessions you started in a terminal. `storage/` is SQLite (better-sqlite3) with numbered migrations in `migrations.ts`. There are also folders for git and GitHub, voice, music, rooms and workflows.
- `src/renderer` has one folder per window. `office/` is the main window, including the 3D room, the board, chats and the dashboard. `overlay/` is the desk-mode strip. `quickchat/` and `strip/` are the small ones.
- `src/shared` is plain TypeScript with no Electron or DOM imports: reducers, parsers, the settings schema, layout maths. Both sides import it, and most of the tests are here.
- `src/hook` holds the small scripts that Claude Code runs before a tool call. They are built as separate bundles and talk to the approval server on 127.0.0.1. If Crew is not running they exit and the session carries on as if Crew was not installed.

## Agents

Each agent is a character plus an adapter. `MockAdapter` plays scripted events and is what you get with no CLI installed. `ClaudeCodeCLIAdapter` runs `claude` and parses its stream. Codex and Gemini go through `agents/engines`. Adapters emit normalized events, the reducer in `src/shared/agentReducer.ts` folds them into state, and the character animates from that state. Crew only starts a turn when you do something. `zeroAppAiCalls.test.ts` is there to keep it that way.

## Assets

Everything under `assets/` has an entry in `assets/manifest.json` with its author and licence. The app serves the folder to the renderer over a `crew-asset://` protocol (`src/main/assets`). A character is a model plus a small `.char.json` that says which animation plays in which state. An entry marked `needed` has no file, and the app skips it, which is how a missing optional asset is handled.

`tools/blender` has the Python scripts that build the furniture variants and the catalog thumbnails. The `.mjs` files in `scripts/` run them.

## Tests

Vitest, with the tests next to the code (`foo.ts` and `foo.test.ts`). `npx vitest run` runs all of them. `scripts/e2e` has a few drivers that launch the built app with mock CLI tools and a throwaway profile, so they never touch your real Claude Code or Crew data.
