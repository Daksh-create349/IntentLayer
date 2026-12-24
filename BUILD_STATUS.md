# IntentLayer Build Status

Last updated: 2026-12-24
Overall status: All automatable production checks pass (0 vulnerabilities, 0 lint issues, 27 unit/integration tests, 33/33 cross-browser E2E tests across Chromium, Firefox, WebKit). Ready for pilot testing.

## Verified Results (Measured Locally via `npm.cmd run verify`)

- `npm.cmd audit`: **0 vulnerabilities** (runtime and dev dependencies)
- `npm.cmd run build`: PASS (`core`, `dom`, `react`, `lab`; lab JS 180.06 kB / 56.82 kB gzip, CSS 8.13 kB / 2.25 kB gzip)
- `npm.cmd run typecheck`: PASS (`core`, `dom`, `react`, `lab`, `tests/e2e`)
- `npm.cmd run lint`: PASS (0 errors, 0 warnings)
- `npm.cmd test` (Vitest v5.1.2): PASS (3 files, 27 tests: 16 core, 8 dom, 3 react)
- `npm.cmd run verify:vanilla`: PASS (`VANILLA_TARBALL_SMOKE_OK review RECENT_SUBSTITUTION`)
  - Packed tarballs (`license: "MIT"`, `sideEffects: false`): `core` 15,318 B, `dom` 9,499 B, `react` 7,772 B
- `npm.cmd run e2e`: PASS (**33/33** in 49.1s: 11/11 Chromium, 11/11 Firefox, 11/11 WebKit)
  - Covers unprotected swap reproduction, guarded pre-press & mid-press (`MID_PRESS_SUBSTITUTION`) swaps, Escape cancel, Enter activation, explicit new-recipient confirm, Tab/Shift+Tab focus trap, ARIA dialog/labelledby/describedby, live status region, Files scenario, 320/390/1440 px layout, zero external network requests.
- Baseline reproduction (`artifacts/baseline-results.json`): 4/4 pre-swap Asha, 6/6 post-swap Neha (bug reproduced), 6/6 locator Asha, 10/10 frozen Asha, all button rects unchanged.
- Sweep report (`artifacts/report.json`, `artifacts/report.html`): 15 simulated trials; 5 unguarded wrong commits, 4 guarded reviews caught & cancelled, 1 missed conflict beyond 300 ms lookback, 0/3 stable-case reviews, 0 extra commits.
- Benchmark (`artifacts/benchmark.json`, Node v26.15.1, 500 warm-up, 5,000 samples): stable median 0.9 µs / p95 3.6 µs; conflict median 1.3 µs / p95 3.5 µs; 128 history cap enforced across 1,000 updates.

## Items Requiring Physical Devices / Humans (Cannot Be Automated)

- Real iOS Safari & Android Chrome manual testing on physical touch hardware.
- Human screen reader testing (NVDA / VoiceOver / TalkBack).
- Real-user usability study to validate the 300 ms lookback hypothesis (Optional Prompt A).
- Install `git`, initialize repo, and push to GitHub to run `.github/workflows/ci.yml` on a clean remote runner.
- Architectural blind spots documented by design in `README.md`: swaps strictly older than `lookbackMs`, CSS-transformed hit targets, iframes, Shadow DOM, unregistered controls.
