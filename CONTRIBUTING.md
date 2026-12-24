# Contributing to IntentLayer

Thanks for contributing. Keep changes small, deterministic, and strictly scoped.

## Setup

```bash
npm ci
npx playwright install chromium
```

On Windows PowerShell 5.1, use `npm.cmd` and `npx.cmd` if script execution policy blocks `.ps1` wrappers.

## Before Opening a PR

Run the full verification suite:

```bash
npm run verify
```

This runs:
1. `npm run build`
2. `npm run typecheck`
3. `npm run lint`
4. `npm test`
5. `npm run verify:vanilla` (verifies packed `.tgz` artifacts outside the monorepo)
6. `npm run e2e` (deterministic Playwright Chromium suite)

## Guidelines

- Keep `@intentlayer/core` free of browser globals and framework imports.
- Never feed expected user intent, scenario names, or test ground truth into the detector.
- Route protected actions through a single `onCommit` callback.
- Add regression tests for every bug fix.
- Do not fabricate metrics, test results, or browser compatibility claims.
