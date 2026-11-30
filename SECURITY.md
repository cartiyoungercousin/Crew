# Security

If you find a security problem, please report it privately: use "Report a vulnerability" under the Security tab of this repository. If that is not available, open an issue that says you have a security report, without the details, and I will get in touch.

This is a one-person project, so there is no bounty and no promised response time. I will read it and fix real problems quickly.

## What Crew touches on your computer

- It starts `claude`, `codex` or `gemini` as child processes, in project folders you pick. It does not read or copy their logins, and it removes `ANTHROPIC_API_KEY` from the environment it passes to Claude Code.
- It reads Claude Code session files under `~/.claude/projects`, read only, to show sessions you started in a terminal. Nothing is written back to them.
- If you turn on terminal sessions, it adds hook entries to Claude Code's `settings.json`. It shows the diff first, saves a timestamped backup, and the same screen has an Uninstall button that removes only its own entries.
- It runs two small HTTP servers on 127.0.0.1 on random ports, each protected by a random per-run token. The hook scripts talk to them.
- The hooks Crew adds to your own Claude Code settings always fail open. If Crew is closed, crashed, unreachable, slow or answers with anything unexpected, the hook prints nothing and exits 0, and your terminal session carries on as if Crew were not installed. The only thing a hook ever prints is an Allow or Deny you clicked in Crew. For agents Crew starts itself, an unreachable Crew means its approval hook gives no decision, and the Claude Code CLI falls back to its own permission rules, which in those headless runs refuse anything that would need a prompt.
- It keeps its data (SQLite database, logs, workspaces) in `%APPDATA%\crew` on Windows and `~/Library/Application Support/crew` on macOS. Logs record event types and errors, not your messages, and anything that looks like a token is replaced before it is written.

## Network

Crew makes no network requests by default and has no telemetry. These are the exceptions:

- Voice input downloads a speech model and a small program when you press Download in Settings, then checks their checksums.
- Links open in your normal browser when you click them.
- The GitHub features run your own `git` and `gh`.

If you see Crew doing something that is not on this list, that is a bug and I want to know.
