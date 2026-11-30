# Crew

![Eight agents at their desks in one room](docs/images/office.png)

Crew puts your AI coding sessions in a small 3D office. Every Claude Code, Codex or Gemini session gets a character at a desk, so you can see who is working, who is waiting for you and who has finished without switching windows. When a session wants to run a command or edit a file, the question shows up over its character and you answer it there.

I made it because I kept alt-tabbing between terminals to see what my agents were up to, and a wall of scrolling text is not much fun to look at. The office is the default. There is also a plain board and dashboard view for when you want something quieter.

Crew never calls an AI itself. It starts the command line tools you already have and uses the login they already have. Everything stays on your computer. No account, no telemetry, no auto-update.

![The board view, one column per state](docs/images/board.png)

The screenshots use mock agents and made-up numbers.

## Download

Installers are on the [releases page](https://github.com/cartiyoungercousin/Crew/releases): a Windows installer and a macOS dmg for Apple silicon and for Intel. I develop and test on Windows. The Mac builds come out of CI and have seen less use.

The builds are not code signed yet, so the first launch asks for a click:

- Windows shows "Windows protected your PC". Click More info, then Run anyway.
- macOS refuses the app the first time. Open System Settings, go to Privacy & Security, scroll down and click Open Anyway next to Crew. On macOS 15 this is the only way. Right-click and Open no longer works.

You need at least one of Claude Code, Codex CLI or Gemini CLI installed and logged in. Run `claude --version` in a terminal to check. There is no place to enter an API key.

## Build from source

You need Node 22 or newer.

```
npm ci
npm run dev
```

If Electron complains that its binary is missing, run `node node_modules/electron/install.js` once. `npm run typecheck` and `npx vitest run` are what CI runs. `npm run dist:win` and `npm run dist:mac` make installers in `release/`. The layout of the code is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

The background music is six tracks released as CC0 or CC BY, credited in [CREDITS.md](CREDITS.md). Four of the VRoid sample characters are included, but I could not confirm their CC0 label on VRoid's site, only the terms inside the model files, which allow redistribution. The same file has the details.

## Privacy

Crew reads Claude Code's session files on your disk, read only, so it can show sessions you started in a terminal. It only edits Claude Code's `settings.json` if you turn on terminal sessions, and it shows you the change first. It does not make network requests on its own. The one optional exception is the speech model download, and only when you press the button. More in [SECURITY.md](SECURITY.md).

Crew is an independent project. It is not affiliated with Anthropic, OpenAI or Google.

## Licence

MIT. The third party art and sound keep their own licences, listed in [CREDITS.md](CREDITS.md).
