# Contributing

Bug reports and small fixes are welcome. For anything bigger, open an issue first so we do not both build it.

To work on it:

```
npm ci
npm run dev
```

Before sending a pull request run `npm run typecheck` and `npx vitest run`. Tests sit next to the code they cover.

A few rules I would like to keep:

- Crew itself makes no AI calls. A test fails if any code path starts an agent turn that you did not ask for.
- No new network requests without a setting that is off by default, and a line in SECURITY.md.
- New art or sound needs an entry in `assets/manifest.json` with its author and licence. CC0 is easiest. Nothing non-commercial.
- Keep comments short. Say why, not what.
