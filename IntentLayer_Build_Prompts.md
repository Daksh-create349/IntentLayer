# IntentLayer | Build prompts for Antigravity and Codex

**First milestone** — Reproduce a wrong-recipient tap, catch it before the application acts, and show that stable taps still work normally.

## How to use this file

1. Open a new project folder named `intentlayer` in your coding agent. Put this file at its root or attach it to the conversation.
2. Paste the launch prompt below. It tells the agent to implement the entire web MVP. You do not need the earlier Python experiment, any API key or a paid AI service.
3. For more control, paste the step-by-step prompt instead. Use one numbered section at a time in the same project.
4. Use the optional prompts only after the web demo passes. The first eight prompts are enough for a working SDK, demo, test runner and integration example.

### Launch prompt — build the complete web MVP

```text
Read IntentLayer_Build_Prompts.md in full. Treat "Project brief" as the product specification and execute Prompts 1 through 8 in order in this workspace. Implement the software now. Do not stop after writing a plan or generating the UI. Use the actual SDK in every protected example. Test each milestone, fix failures and keep going. Use your judgment for routine implementation decisions. Preserve existing work and record progress in BUILD_STATUS.md so another session can resume. Leave optional extensions out of the MVP. Run locally, without sending anything to real recipients, publishing packages or deploying. Finish with the exact commands and local URL, a 60-second demo, measured test results, and a list of remaining limitations. If an environment blocks a check, explain it and complete all independent work.
```

### Step-by-step prompt — use instead of the launch prompt

```text
Read IntentLayer_Build_Prompts.md and BUILD_STATUS.md if present. Use the Project brief throughout. Implement only the next unfinished numbered MVP prompt, starting with Prompt 1. Run its acceptance checks, fix failures, update BUILD_STATUS.md and show me how to verify the result. Stop at the end of that milestone.
```

## Project brief

Build **IntentLayer**, an opt-in SDK for websites that catches a specific interaction error. A person aims at one visible action. Before activation, a refresh puts a different action in that spot. The SDK detects evidence of the change and lets the person review the choice before the host app commits it.

The SDK cannot read a user's mind, see a finger before it touches glass, or control unrelated installed apps. Describe what changed. Never claim to know which choice a person intended. The first version uses deterministic rules. The test harness alone knows the scripted goal.

**Product surfaces**

- A TypeScript SDK with a framework-independent decision engine, a DOM adapter and a thin React integration.
- A mobile-first React demo with a fictional contact picker, live event timeline, guarded and unguarded modes, plus a second use case.
- A Playwright runner that varies refresh and tap timing, tests actual coordinates and produces a reproducible report.
- A minimal consumer app that imports the built package. Setup, API documentation and tests must work from a clean checkout.

**Architecture**

Use TypeScript in strict mode, React, Vite, npm workspaces, Vitest and Playwright unless the existing repository already supplies equivalents. Prefer a small dependency set. Use compatible stable versions, validate them against the installed runtime and commit a lockfile to the project files. Use cross-platform scripts for macOS and Windows. Prefer packages/core, packages/dom, packages/react, apps/lab, examples/vanilla and tests/e2e. A separate backend, database, LLM or browser extension is unnecessary for this MVP.

**Non-negotiable behaviour**

- An app explicitly registers protected buttons and passes its final operation through the guard. The guard must run before that operation. A toast shown after an action has already happened fails the specification.
- Distinguish a physical slot from its logical action. Two rows may keep exactly the same size and position while their recipient IDs change. A single recipient can also move to another row. Use opaque action IDs and distinct slot IDs. Keep names and other presentation data in the host app.
- Use a single commit path. No silent rerouting, synthetic click replay, blanket page interception or extra submission on confirmation. Never execute a stale, disabled, removed or unregistered action. Default to cancel or review if a protected action cannot be validated.
- Process only scoped, ephemeral interaction data. No background recording, screenshots of users, keystroke contents, private messages, credentials, real transactions or remote analytics. All examples are local simulations with fictional data. Display this clearly.
- Start with a configurable 300 ms lookback. This is an engineering hypothesis, not a proven human reaction time. Make the boundary explicit. Normal stable taps must remain one-step.
- Test with a controlled clock for exact boundaries, plus actual browser input for integration. Never feed the expected recipient, scenario name, planned refresh time or the harness's ground truth into detection.
- After each numbered task, run relevant checks. Record commands, outcomes, design decisions and unresolved issues in BUILD_STATUS.md. Never mark a skipped test as passed.

## Prompt 1 — Build a failing example first

```text
Read the Project brief. Inspect the repository, create the minimal workspace and implement an unprotected recipient picker first. I want to reproduce a real UI timing problem before building its solution.

Render two equally sized, fixed-position rows for fictional users Asha and Neha. The first row initially belongs to Asha. On Start, schedule a refresh after 225 ms. Swap both visible labels and the underlying recipient IDs, retaining the same button nodes and geometry. A tap appends the selected ID to a local, append-only simulated action log. No network request. Show Reset, adjustable refresh delay and Freeze order. Reset must clear pending timers and previous selections.

Use a 390 x 800 touch-enabled browser viewport. Capture the first row's centre before the refresh. Reproduce three strategies on fresh state for each trial:
A. Locate Asha by accessible name at activation time.
B. Tap the previously captured coordinates without re-querying the target.
C. Tap those coordinates with order frozen.

Use requested delays of 40, 80, 120, 160, 250, 300, 350, 400, 450 and 500 ms. Log scheduled and observed refresh and activation times. Record the actual recipient. If available, count layout-shift entries as a diagnostic only. Label unsupported metrics as unavailable.

Acceptance: a controlled before-refresh tap selects Asha. After a confirmed swap the same point selects Neha, while the named locator and frozen order select Asha. Check that button rectangles did not change. Do not hardcode trial counts as a success condition. Provide a command to reproduce this baseline at any time.
```

## Prompt 2 — Implement the decision engine

```text
Implement packages/core as a pure TypeScript state machine with an injectable monotonic clock and no browser imports. Expose a typed API, small enough to test independently. Include states for idle, pressed, awaiting review, committed and cancelled. Return explicit decisions such as allow, review or cancel with machine-readable reasons.

Keep a bounded history scoped to a protected region. Each snapshot carries a monotonic timestamp, region revision, slot ID, opaque action ID, enabled state and rectangle in viewport coordinates. Store change points plus the last baseline preceding the lookback window. Bound memory by time and count. Mark insufficient history explicitly if the history overflows.

For a pointer activation compare the action at the press point over the recent lookback, the action at pointerdown, and the currently valid action at activation. The lookback starts at pointerdown minus the configured interval. Keep evidence captured on press even if the user holds the pointer longer than that interval.
- Allow a stable valid action when there is no conflicting evidence.
- Review a recent A to B substitution at the same point, including a swap before pointerdown. Also review changes between press and activation, even if the slot changed back.
- A new target with no earlier occupant is different from a known replacement. A stable label change with the same logical ID is not a swap.
- Cancel on pointer cancellation, invalidated state, an inaccessible destination or a stale pending operation. Suppress accidental activation after a drag or scroll. Avoid confusing unrelated pointer IDs.
- Handle keyboard and assistive activation without inventing pointer coordinates. Compare the focused action with the current action if a focus history exists. Preserve normal accessible activation of a stable control.
- A pending decision has a single-use token. On resolution revalidate the chosen action and revision. Expired, duplicated or already consumed resolutions do nothing. Offer cancel at every review.

Write table-driven tests covering 299, 300 and 301 ms with an inclusive 300 ms boundary, stable controls, changes elsewhere, A to B to A, repeated labels with distinct IDs, disappeared targets, unknown history, simultaneous pointers, long press, cancellation, stale confirmation and duplicate callbacks. Document exactly how ambiguous cases are handled. Run the tests.
```

## Prompt 3 — Connect the engine to actual web controls

```text
Implement packages/dom and packages/react. Keep the engine independent of React. Design a simple scoped API equivalent to createGuard, register or update, requestActivation, resolve, subscribe and destroy. Supply typed usage examples matching the real exports.

Use explicit registration and synchronous host updates as the authoritative source for action identity. Support fixed DOM rows whose IDs change, keyed nodes moving rows and remounted buttons. Snapshot the initial state before interaction and update history at relevant changes. In React, synchronise after DOM commit before paint where practical. Use scoped MutationObserver and ResizeObserver as fallbacks, with batched geometry reads and immediate revalidation on activation. A DOM mutation alone cannot reveal a changed JavaScript callback. Explain why host integration is required.

Handle pointerdown, pointerup, pointercancel, scrolling, window and container resizing, focus, keyboard activation, nested icons and unmount. Keep coordinates in one consistent space. Invalidate stale geometry after viewport movement. For unsupported interactions, cancel or request review on registered controls only. No document-wide recording. Use native buttons with type=button for examples.

Make the final host callback the only path that appends an operation. Resolve the action by validated ID, never by a stale array index. Prevent React Strict Mode double registration, duplicate touch/click handling and pending work after destroy. Confirm the SDK can be disabled or removed cleanly.

Acceptance: demonstrate the original same-geometry swap through the actual DOM adapter. A swap 25 ms before pointerdown must trigger review. A change after pointerdown must also be caught. A stable tap must commit exactly once. Add an unrelated button and prove its normal interaction is unaffected.
```

## Prompt 4 — Build the human-facing demo

```text
Build the main demo in apps/lab. Start on a working experiment rather than a marketing homepage. Make it look like a polished product testing tool. Use warm off-white, near-black text, a precise blue accent and amber only for uncertainty. Use restrained typography, generous spacing, visible focus, accessible contrast and compact labelled controls. Avoid decorative gradients, fake activity, meaningless percentages and excessive cards.

On desktop put the functional mobile contact picker on the left and a synchronised timeline on the right. On mobile put the picker first. Include Try manually, Run demonstration, Reset, protection off/on, Freeze order, refresh timing and a clearly labelled advanced lookback control. Do not allow two experiments to overlap. Show actual recorded events and elapsed times, including the simulated commit count. The comparison must use the same starting data and timings.

If a recently changed target is about to commit, show an accessible review dialog. Example copy:
"The first row changed from Asha to Neha. Who should receive this demo message?"
Offer visibly distinct, explicit actions for Asha, Neha and Cancel. Only show currently valid choices, give Cancel initial focus, support Escape, keep focus in the dialog and return it sensibly. Freeze or revalidate choices while the dialog is open. A later data change must invalidate stale confirmation. Never pick a recipient by default. Announce the final simulated outcome through an accessible status region.

Add a second scenario where a refreshed file list replaces Report.pdf with Budget.pdf at a fixed row. Use Move to demo trash as the operation. Reuse the exact SDK with no person-specific rules. Reset restores the files. No real files are touched.

Acceptance: I can reproduce the issue in under one minute, see the unprotected outcome, turn on protection, repeat the scenario, choose deliberately or cancel, then verify one or zero simulated operations. Do not use a hardcoded review screen, and do not let Run demonstration auto-confirm for the user.
```

## Prompt 5 — Build the automated test runner and report

```text
Build a reusable Playwright test helper for apps I own or have permission to test. Start with the local lab. The helper should capture a target's coordinates and logical ID before a change, run a supplied refresh action, replay the original point at different delays and inspect the actual host operation log. Include locator, coordinate, frozen and guarded modes. Never send messages or submit real operations.

Use deterministic time controls for exact ordering tests. In a separate real-time sweep, record actual clock readings, whether the swap occurred before the tap, platform and viewport. Classify timing misses or unavailable browser features separately. Do not make CI depend on an exact real-time error count.

Test substitutions before pointerdown and between press and activation, removed rows, same-ID label changes, stable taps, expired windows, modal cancellation, confirmation of either valid option, a second refresh during review, repeated activation while pending, scroll, reset, unmount, keyboard input, touch and mouse. Include an intentional selection of the new recipient immediately after a swap. That case measures unnecessary friction. Also include a swap older than the lookback where the guard may miss the original aim. Report the limitation honestly.

For each guarded review assert that no operation is recorded until an explicit valid choice. Assert that cancel records zero, one confirmation records exactly one and repeating the confirmation cannot duplicate it. Compare identical scenarios with the guard off and on.

Export JSON and a readable HTML report with the run settings, scenario, scripted goal, observed events, decision, final action and replay command. Report wrong commits, stable-case reviews, missed conflicts, cancelled trials, unresolved reviews and extra commits separately. Show denominators and label every result as simulated. Never count a cancelled or unresolved trial as a successful completion. The scripted goal belongs only to the evaluator.

Acceptance: a single command runs the suite and creates both reports. Ensure at least Chromium is exercised. Run additional installed browsers and explicitly list anything untested.
```

## Prompt 6 — Make the SDK usable outside the demo

```text
Build the SDK packages, generate TypeScript declarations and define clean package exports. Keep React optional for non-React users. Add a minimal standalone vanilla TypeScript consumer and a React integration snippet. Verify the consumer can use the locally packed package artifacts without importing the lab or reaching into source directories. Package all required local dependencies together and resolve local versions without publishing.

Provide a concise README with installation, a minimal protected button, updating the same slot to a different action ID, explicit confirmation, cancellation, cleanup, browser limitations and an integration checklist. Explain the difference between changing text and changing action identity. Explain how bypassing the guarded callback leaves an operation unprotected.

Measure the built bundle size, memory bounds and decision latency on a repeatable local workload. Show median and p95, workload, environment, sample count, warm-up and units. Separate pure engine cost from DOM measurement and rendering. Do not invent results or claim device-wide performance from a desktop run.

Test hundreds of register/update/destroy cycles. Verify no duplicate handlers, runaway history or late commits. Inspect network requests in a production preview to confirm there is no telemetry. Fix unnecessary rerenders and layout reads. Report known blind spots, particularly unsupported transforms, embedded frames, custom controls and changes outside registered regions.
```

## Prompt 7 — Audit the user experience and edge cases

```text
Review this project as a critical engineer and accessibility tester. Inspect the implementation and exercise the running production build. Prioritise an operation executing before review, a duplicate commit, a stale recipient, cross-instance leakage, false warnings and controls that stop working.

Test desktop and phone widths including 320, 390 and 1440 CSS pixels. Test long names, repeated display names with different IDs, zoom, reduced motion, keyboard-only navigation, visible focus, dialog lifecycle and status announcements. Use fictional data. Inspect actual screenshots locally for clipping, overlaps and misleading states. Distinguish automated accessibility checks from testing with a real screen reader.

Challenge the detector with cases it should ignore. Include a rapidly updating clock, a changed avatar with the same recipient, a moved row elsewhere, a refreshed list with identical IDs, scrolling and a stable user pressing Enter. Confirm no unrelated control is affected. Check that resetting during a warning cannot commit anything. Test two independent guards on one page.

Fix verified defects, add regression tests and rerun all checks. Produce a short QA report with reproduction steps, fixes, remaining limitations and any manual checks still needed. Avoid claims of production readiness or reliable intent prediction without evidence.
```

## Prompt 8 — Finish and hand over a runnable project

```text
Complete the web MVP. From a clean temporary copy or isolated local checkout, verify installation using the committed lockfile, browser setup, type checks, lint, unit tests, integration tests, end-to-end tests, packaging and production builds. Do not delete or overwrite the user's working files. Ensure all documented npm scripts exist and have been run where possible.

Add a CI workflow for clean install, build, type check, lint and deterministic browser tests. Retain only synthetic test reports and failure artifacts. Keep timing sweeps separate from deterministic pass/fail assertions. Add local preview and static hosting instructions for the demo. Do not publish, push, connect external accounts or deploy automatically.

Deliver README.md, BUILD_STATUS.md, the actual packages, lab, example consumer, test runner, report output instructions and a one-minute demo script. Include a diagram of the input-to-decision-to-commit sequence. Describe the privacy boundary, known false positives, known misses, supported inputs and current test coverage.

Start the local demo if the environment allows. Give me the exact URL and commands for a fresh machine. Summarise what works, which checks actually ran, which numbers were measured, what remains unverified and the most useful next experiment. Finish the implementation rather than returning a list of recommendations.
```

## What to verify yourself in 60 seconds

| Action | Expected observation |
| --- | --- |
| Turn protection off and run the timed swap | The original tap point can select Neha after Asha moves. |
| Turn protection on and repeat | The review dialog appears before the simulated operation log receives anything. |
| Choose Cancel | The operation count remains zero. |
| Repeat and choose Asha | Asha is selected exactly once, provided she is still available. |
| Freeze the order and tap normally | The stable action completes once without a warning. |
| Try the file scenario | The same generic detector protects a different kind of action. |

If the lab always warns, always selects Asha, or changes what the timeline says without changing the actual operation log, the implementation has failed.

## Optional extensions

Use these as separate prompts after the MVP works. They are independent of one another unless explicitly stated.

### A — Test whether people actually benefit

```text
Add a separate opt-in local usability-study mode to the existing IntentLayer lab. Use only fictional tasks. Show the assigned target before a trial, vary condition order across participants, and include unchanged controls, refreshes, intentional new-target selections and interrupted trials. Keep the assigned goal inaccessible to the detector. Provide informed opt-in, a clear stop button, a local delete option and anonymous export under the participant's control. Do not begin collecting real participant data.

Measure wrong commits, successful completion, cancellations, time to completion, review frequency and deliberate changes of mind. Include a post-trial question when the result differs from the goal. An assigned target alone does not establish human intent. Store only minimal derived measurements with a random session code, no names, screenshots or raw movement traces. Write a pilot protocol, data dictionary and analysis script. Demonstrate the pipeline with synthetic data clearly labelled as such. Explain how to compare paired outcomes and report uncertainty without overstating a small study.
```

### B — Add a learning model only if evidence supports it

```text
Read the study protocol from optional prompt A. Build a local Python experiment using pandas and scikit-learn. Use only consented, de-identified data explicitly provided for this purpose. If no real data exists, create a synthetic pipeline smoke test and clearly mark real performance as unknown.

Predict whether review might be useful using only pre-decision features such as time since identity change, number of changes, pointer category, target dimensions and movement during the press. Do not use the scripted goal, final chosen ID, confirmation outcome, participant ID or post-action signals as features. Define labels carefully and exclude ambiguous examples. Split by participant before fitting preprocessing and keep a held-out test group. Avoid learning merely from cases the existing guard chose to interrupt.

Compare the deterministic rules to logistic regression and one tree-based baseline. Report precision, recall, false-review rate, missed wrong actions, calibration and uncertainty. Include the cost of unnecessary prompts. If the sample is inadequate, say so. Keep the model in local shadow mode, with no power to commit an operation or silently bypass an existing review. Do not ship a model based solely on synthetic data.
```

### C — Build an Android version for apps that integrate the SDK

```text
Port the verified decision rules to a separate Android library using Kotlin and Jetpack Compose. Start with shared JSON test vectors from the TypeScript engine and require matching decisions. Build an Android sample containing the same fictional contact picker and an accessible confirmation dialog. Track logical action IDs independently from row position. Handle recomposition, lazy list recycling, scrolling, configuration changes, multiple pointers, cancellation, focus and lifecycle cleanup.

Limit the library to the host app's own registered controls. Do not request system-wide accessibility control, overlays, screen capture or unrelated permissions. Keep all decisions local. Add unit tests, Compose UI tests, a minimal integration example and Android Studio setup instructions. Run emulator or device tests where available. Distinguish device results from JVM-only results and document remaining limitations.
```

### D — Turn the runner into a developer tool

```text
Extract the Playwright runner into a local command-line tool for projects whose owners have opted in. Accept a test scenario module declaring the initial target, refresh operation, completion signal, mock commit log and delay matrix. Include an example configuration, deterministic replay, machine-readable JSON, human-readable HTML and meaningful exit codes. Add comparison against a previous report to show newly introduced wrong-target commits. Distinguish a failed assertion from an inconclusive timing run or setup failure. Use only synthetic local fixtures by default. Verify that an unrelated sample app can integrate the runner without importing the lab.
```

## Recovery prompts

### Resume after a context reset

```text
Read IntentLayer_Build_Prompts.md, BUILD_STATUS.md and the existing code. Check the actual files and rerun the latest acceptance test before trusting the status notes. Continue from the first unfinished MVP item through Prompt 8. Preserve working features and user edits. Do not re-scaffold or add optional features.
```

### Fix a broken implementation

```text
Reproduce the failure on the current project and trace the real operation callback. Write the smallest failing regression test, identify the cause, correct it and rerun the affected suite plus the baseline. Do not weaken assertions, change expected outcomes to match bugs, hardcode timers into the detector or hide a failure behind the UI. Tell me the root cause, changed files, commands run and remaining risks.
```

### Check whether the coding agent built a real SDK

```text
Audit the project as an independent SDK consumer. Remove all reliance on demo scenario names, hardcoded recipient labels and test-only goal information. Create a fresh local consumer with arbitrary IDs and a different refresh delay. Demonstrate one stable action, one pre-press substitution, one mid-press substitution and one invalidated review. Verify the real operation log in each case. Fix any dependency on the demo and report evidence from the tests.
```
