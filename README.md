# IntentLayer

**Catch late-refresh target swaps before your web app commits the wrong action.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-1d4ed8)](./.github/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6)](./tsconfig.base.json)
[![Audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-16a34a)](./package-lock.json)

IntentLayer is an opt-in, zero-telemetry TypeScript SDK that protects explicit actions in web applications from a subtle UI timing bug: a user aims at one visible control, a late list refresh swaps a different logical action into the exact same spot, and the tap executes the wrong operation.

> **Important honesty note:** IntentLayer cannot read a user's mind, predict a finger before touch, or monitor unrelated apps. It tracks **what changed** inside explicitly registered controls and pauses the commit so the user can pick a valid option or cancel. All demos and reports in this repository are **local simulations using fictional data**.

---

## Table of Contents

- [The Problem](#the-problem)
- [How It Works](#how-it-works)
- [Packages & Architecture](#packages--architecture)
- [Quick Start (Try the Lab)](#quick-start-try-the-lab)
- [60-Second Demo Script](#60-second-demo-script)
- [Integration Guides](#integration-guides)
  - [React Drop-In (`@intentlayer/react`)](#react-drop-in-intentlayerreact)
  - [Vanilla TypeScript / JS (`@intentlayer/dom`)](#vanilla-typescript--js-intentlayerdom)
  - [Pure Decision Engine (`@intentlayer/core`)](#pure-decision-engine-intentlayercore)
- [Core Concepts](#core-concepts)
- [API Reference](#api-reference)
- [Measured Verification & Benchmarks](#measured-verification--benchmarks)
- [Testing & Scripts](#testing--scripts)
- [Privacy Boundary & Security](#privacy-boundary--security)
- [Known Limitations & Blind Spots](#known-limitations--blind-spots)
- [Integration Checklist](#integration-checklist)
- [Roadmap](#roadmap)
- [Contributing & License](#contributing--license)

---

## The Problem

Consider a contact picker with two fixed-position rows:

1. Row 1 shows **Asha** (`contact-asha`). Row 2 shows **Neha** (`contact-neha`).
2. The user decides to tap **Asha** and moves their thumb toward Row 1.
3. At `225 ms`, a background refresh finishes. It reuses the exact same DOM nodes and bounding boxes, swapping Row 1 to **Neha** (`contact-neha`) and Row 2 to **Asha**.
4. At `250 ms`, the user's tap lands on Row 1's coordinates.
5. Without protection, the app immediately executes the action for **Neha**.

Layout-shift metrics (CLS) report **0** because no button moved or resized. A post-action toast ("Sent to Neha") is too late — the operation already committed.

IntentLayer reproduces this failure deterministically (`npm run baseline`) and intercepts it **before** the host callback executes.

---

## How It Works

```mermaid
sequenceDiagram
  participant User
  participant Control as Registered Button
  participant DOM as @intentlayer/dom
  participant Core as @intentlayer/core
  participant Host as Host onCommit

  User->>Control: pointerdown / focus
  Control->>DOM: event
  DOM->>Core: snapshot + lookback query
  Note over Core: Inclusive 300 ms lookback<br/>plus mid-press evidence
  User->>Control: pointerup / keyboard activate
  Control->>DOM: activate
  DOM->>Core: requestActivation()
  alt Stable valid target
    Core-->>DOM: allow (actionId)
    DOM->>Host: onCommit(actionId)
  else Recent or mid-press substitution
    Core-->>DOM: review (single-use token, valid options)
    DOM-->>Host: open accessible review dialog
    User->>Host: explicit confirm OR Cancel / Escape
    Host->>DOM: resolve(token, choice)
    DOM->>Core: revalidate revision, option, expiry, token
    alt Valid confirmation
      Core-->>DOM: committed (actionId)
      DOM->>Host: onCommit(actionId)
    else Cancel / stale / duplicate / expired
      Core-->>DOM: cancelled or rejected (0 commits)
    end
  else Cancelled / dragged / scrolled / disabled / removed
    Core-->>DOM: cancel (0 commits)
  end
```

### Decision Rules

For every pointer activation on a registered control, `@intentlayer/core` compares:

1. Actions occupying the press coordinates across the inclusive lookback window `[pointerDownAt - lookbackMs, pointerDownAt]` (default `300 ms`).
2. The action present at `pointerdown` (preserved even if the user holds longer than `lookbackMs`).
3. Any action observed at that slot/point during the press (catches `A → B → A` change-backs).
4. The live, enabled action at activation.

| Condition | Decision | Reason Code(s) |
| --- | --- | --- |
| Stable, enabled control with no conflicting evidence | `allow` | `STABLE_TARGET` / `STABLE_KEYBOARD_TARGET` |
| Recent `A → B` substitution within lookback before press | `review` | `RECENT_SUBSTITUTION` |
| Target changed between `pointerdown` and `pointerup` | `review` | `MID_PRESS_SUBSTITUTION` |
| Slot changed `A → B → A` within lookback or mid-press | `review` | `SLOT_CHANGED_BACK` |
| Keyboard activation after focus target changed | `review` | `FOCUS_TARGET_CHANGED` |
| Target appeared at press point with no prior history | `review` | `NEW_TARGET_NO_HISTORY` |
| Bounded history evicted entries inside lookback | `review` | `HISTORY_OVERFLOW` |
| Pointer cancelled, dragged, scrolled, or viewport invalidated | `cancel` | `POINTER_CANCELLED` / `POINTER_DRAGGED` / `VIEWPORT_SCROLLED` / `VIEWPORT_INVALIDATED` |
| Target removed, disabled, or unregistered | `cancel` | `TARGET_REMOVED` / `TARGET_DISABLED` / `TARGET_UNREGISTERED` |
| Duplicate, expired, or invalidated review token | `rejected` | `REVIEW_ALREADY_CONSUMED` / `REVIEW_EXPIRED` / `REVIEW_REVISION_CHANGED` |

---

## Packages & Architecture

This repository is an npm workspace monorepo built with TypeScript strict mode (`noUncheckedIndexedAccess: true`), Vite, React, Vitest, and Playwright.

| Path | Package | Description |
| --- | --- | --- |
| `packages/core` | `@intentlayer/core` | Pure TypeScript state machine. Injectable monotonic clock. Zero browser imports (enforced by ESLint). |
| `packages/dom` | `@intentlayer/dom` | Scoped DOM adapter (`createGuard`) connecting native `<button type="button">` controls to the engine. No React dependency. |
| `packages/react` | `@intentlayer/react` | Thin `useIntentGuard` hook + drop-in accessible `<IntentReviewDialog />`. |
| `apps/lab` | `@intentlayer/lab` | Mobile-first interactive demo with Contacts and Files scenarios, live event timeline, and append-only operation log. |
| `examples/vanilla` | `intentlayer-vanilla-example` | Standalone consumer importing packed `.tgz` artifacts with zero React dependency. |
| `tests/e2e` | — | Playwright helper, baseline reproducer, 33 cross-browser deterministic tests, real-time sweep, and JSON/HTML report generator. |

All three SDK packages set `"sideEffects": false` and `"license": "MIT"` with full `.d.ts` declarations and source maps.

---

## Quick Start (Try the Lab)

### Prerequisites

- Node.js 20+ (tested on Node `v26.15.1` on Windows x64)
- npm 10+

> **Windows PowerShell 5.1 note:** If execution policy blocks `npm.ps1` / `npx.ps1`, run `npm.cmd` and `npx.cmd`.

### Install, Build, and Run

```bash
git clone https://github.com/Daksh-create349/IntentLayer.git
cd IntentLayer
npm ci
npm run build
npm run dev
```

Open `http://127.0.0.1:5173`.

To run the production preview build:

```bash
npm run preview -w @intentlayer/lab -- --host 127.0.0.1 --port 4173
```

Open `http://127.0.0.1:4173`.

---

## 60-Second Demo Script

1. Open the lab. Turn **Protection Off** and click **Run demonstration**. Row 1 swaps from Asha to Neha before the simulated tap; the append-only log records **Neha**.
2. Click **Reset**, turn **Protection On**, and click **Run demonstration**. The review dialog opens with **0** simulated commits. Focus lands on **Cancel**.
3. Click **Cancel** (or press **Escape**). Commit count remains **0**.
4. Click **Run demonstration** again and choose **Send to Asha**. Exactly **1** simulated commit is recorded for **Asha**.
5. Check **Freeze order**, click **Reset**, and tap Row 1 manually. The stable tap completes in one step with no warning.
6. Switch to the **Files** tab and repeat. The exact same generic SDK protects `Report.pdf` vs `Budget.pdf` with zero person-specific rules.

---

## Integration Guides

### React Drop-In (`@intentlayer/react`)

Pack local tarballs first (or install from your registry once published):

```bash
npm run pack:sdk
# Outputs artifacts/packages/intentlayer-{core,dom,react}-0.1.0.tgz
```

```tsx
import { useEffect } from 'react';
import { IntentReviewDialog, useIntentGuard } from '@intentlayer/react';

interface Contact {
  id: string;
  name: string;
}

export function ContactPicker({
  contacts,
  sendMessage
}: {
  contacts: Contact[];
  sendMessage: (id: string) => void;
}) {
  const guard = useIntentGuard({
    lookbackMs: 300,
    // Single authoritative commit path. Never call sendMessage inside onClick.
    onCommit: (actionId) => sendMessage(actionId)
  });
  const { syncSlots } = guard;

  // Synchronously tell the guard whenever slot identities change.
  useEffect(() => {
    syncSlots(contacts.map((c, i) => ({ slotId: `slot-${i}`, actionId: c.id })));
  }, [contacts, syncSlots]);

  return (
    <div ref={guard.rootRef}>
      {contacts.map((contact, i) => (
        <button
          key={`slot-${i}`}
          type="button"
          ref={guard.registerSlot(`slot-${i}`, contact.id)}
        >
          {contact.name}
        </button>
      ))}

      {guard.snapshot.pendingReview && (
        <IntentReviewDialog
          review={guard.snapshot.pendingReview}
          getLabel={(id) => contacts.find((c) => c.id === id)?.name ?? id}
          onConfirm={guard.confirm}
          onCancel={guard.cancelReview}
        />
      )}
    </div>
  );
}
```

`<IntentReviewDialog />` includes zero-CSS-setup defaults, **Cancel-first initial focus**, `Escape` cancellation, `Tab` / `Shift+Tab` focus trapping, focus restoration on close, and only renders currently valid choices from `review.options`.

### Vanilla TypeScript / JS (`@intentlayer/dom`)

```ts
import { createGuard } from '@intentlayer/dom';

const guard = createGuard({
  root: document.getElementById('picker'),
  lookbackMs: 300,
  onCommit: (actionId) => appendOperation(actionId)
});

// Register native buttons with distinct slotId and opaque actionId.
guard.register({ slotId: 'slot-1', actionId: 'contact-asha', element: row1Btn });
guard.register({ slotId: 'slot-2', actionId: 'contact-neha', element: row2Btn });

// When a refresh swaps IDs at fixed DOM nodes:
guard.updateBatch([
  { slotId: 'slot-1', actionId: 'contact-neha', element: row1Btn },
  { slotId: 'slot-2', actionId: 'contact-asha', element: row2Btn }
]);

// Subscribe to render your own review UI when guard.getPendingReview() is non-null.
const unsubscribe = guard.subscribe((snapshot) => {
  if (snapshot.pendingReview) {
    showReviewModal(snapshot.pendingReview, {
      onConfirm: (actionId) =>
        guard.resolve(snapshot.pendingReview!.token, { type: 'confirm', actionId }),
      onCancel: () =>
        guard.resolve(snapshot.pendingReview!.token, { type: 'cancel' })
    });
  }
});

// Clean up on teardown.
unsubscribe();
guard.destroy();
```

See the full runnable consumer in [`examples/vanilla/src/main.ts`](./examples/vanilla/src/main.ts).

### Pure Decision Engine (`@intentlayer/core`)

Use `@intentlayer/core` directly for simulations, server-side replay tests, or porting to other platforms:

```ts
import { createDecisionEngine } from '@intentlayer/core';

let t = 1000;
const engine = createDecisionEngine({
  now: () => t,
  lookbackMs: 300,
  maxHistoryEntries: 128
});

engine.register({
  slotId: 'slot-1',
  actionId: 'action-a',
  enabled: true,
  rect: { x: 20, y: 100, width: 320, height: 64 }
});

t = 1500;
engine.update({
  slotId: 'slot-1',
  actionId: 'action-b',
  enabled: true,
  rect: { x: 20, y: 100, width: 320, height: 64 }
});

t = 1525;
engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: { x: 180, y: 132 } });
t = 1540;
const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: { x: 180, y: 132 } });
// decision.kind === 'review', decision.reasons includes 'RECENT_SUBSTITUTION'
```

---

## Core Concepts

- **Slot ID vs. Action ID**: `slotId` identifies a physical row/position (`slot-1`). `actionId` is an opaque logical identity (`contact-asha`, `file-report`). Two rows can keep identical size and position while their `actionId`s swap.
- **Text Change vs. Identity Change**: Updating a button's label from `"Asha"` to `"Asha (Online)"` while keeping the same `actionId` is **not** a swap and commits in one step.
- **Geometry Shift vs. Identity Change**: Geometry-only `rect` updates are recorded in history for accurate pointer hit-testing without falsely invalidating an open review confirmation. Logical identity or `enabled` changes bump `revision` and invalidate stale confirmations.
- **Single Commit Path**: Never run side effects from `onClick`. Only `onCommit` may commit an operation. Any code path that bypasses `onCommit` is unprotected.
- **Why Host Integration Is Required**: A DOM `MutationObserver` alone cannot see when a host app swaps JavaScript callbacks or recipient IDs in memory. Explicit `register`, `update`, and `updateBatch` calls are the authoritative source of identity.

---

## API Reference

### `@intentlayer/core`

- `createDecisionEngine(options)`
  - `options.now`: `() => number` monotonic clock (required).
  - `options.lookbackMs`: inclusive lookback before `pointerdown` (default `300`).
  - `options.maxHistoryEntries`: bounded change-point count (default `128`).
  - `options.maxHistoryAgeMs`: retention horizon past lookback (default `5000`).
  - `options.dragThresholdPx`: drag suppression threshold (default `12`).
  - `options.reviewTtlMs`: pending token expiry (default `30000`).
- Methods: `register`, `update`, `updateBatch`, `remove`, `recordFocus`, `recordScroll`, `invalidateViewport`, `handlePointerDown`, `handlePointerMove`, `handlePointerCancel`, `requestPointerActivation`, `requestKeyboardActivation`, `requestProgrammaticActivation`, `resolve`, `subscribe`, `destroy`, `getState`, `getRevision`, `getPendingReview`, `getControls`, `getHistorySize`, `isHistoryInsufficient`.

### `@intentlayer/dom`

- `createGuard(options)`
  - `options.root`: optional container element scoping `MutationObserver` and `ResizeObserver`.
  - `options.onCommit(actionId, context)`: single authoritative commit callback.
  - `options.onEvent(event)`: optional structured timeline hook.
  - `options.enabled`: toggle guard on/off (default `true`).
  - Plus `now`, `lookbackMs`, `maxHistoryEntries`, `dragThresholdPx`, `reviewTtlMs`.
- Methods: `register` (returns cleanup fn), `update`, `updateBatch`, `unregister`, `setEnabled`, `isEnabled`, `syncGeometry`, `requestActivation`, `resolve`, `getSnapshot`, `getPendingReview`, `getRegisteredActionId`, `subscribe`, `destroy`.

### `@intentlayer/react`

- `useIntentGuard(options)` → `{ guard, snapshot, rootRef, registerSlot, syncSlots, confirm, cancelReview }`
- `<IntentReviewDialog review getLabel title description cancelLabel formatChoiceLabel onConfirm onCancel />`

---

## Measured Verification & Benchmarks

All numbers below were measured locally on Windows x64 (`12th Gen Intel(R) Core(TM) i5-12500H`, Node `v26.15.1`).

| Check | Result |
| --- | --- |
| `npm run audit` | **0 vulnerabilities** (runtime and dev dependencies) |
| `npm run build` | PASS (`core`, `dom`, `react`, `lab`; lab JS `180.06 kB` / `56.82 kB` gzip, CSS `8.13 kB` / `2.25 kB` gzip) |
| `npm run typecheck` | PASS (`core`, `dom`, `react`, `lab`, `tests/e2e`) |
| `npm run lint` | PASS (0 errors, 0 warnings) |
| `npm test` (Vitest v5.1.2) | **27/27 passed** (`core`: 16, `dom`: 8, `react`: 3) |
| `npm run verify:vanilla` | PASS (`VANILLA_TARBALL_SMOKE_OK review RECENT_SUBSTITUTION`) |
| `npm run e2e` | **33/33 passed** (11/11 Chromium, 11/11 Firefox, 11/11 WebKit in `49.1s`) |

### Baseline Bug Reproduction (`npm run baseline`, 390×800 touch, 225 ms swap, delays 40–500 ms)

- Before-refresh coordinate taps selecting **Asha**: `4/4`
- After-refresh coordinate taps selecting **Neha** (reproduced bug): `6/6`
- After-refresh named locator selecting **Asha**: `6/6`
- Frozen-order coordinate taps selecting **Asha**: `10/10`
- Button rectangles unchanged across every trial: `true`

### Real-Time Sweep (`npm run e2e:sweep`, 15 simulated trials)

- Wrong commits (unguarded): `5`
- Guarded reviews caught & cancelled: `4`
- Missed conflicts strictly beyond 300 ms lookback (700 ms tap): `1`
- Stable-case reviews: `0/3`
- Extra commits: `0`
- Unresolved reviews: `0`

### Pure Engine Benchmark (`npm run bench`, 500 warm-up, 5,000 samples)

> Measures `@intentlayer/core` only; excludes DOM layout reads and React rendering. Desktop numbers do not guarantee mobile device performance.

- Stable press + release: median **`0.9 µs`**, p95 **`3.6 µs`**
- Conflict press + release: median **`1.3 µs`**, p95 **`3.5 µs`**
- Bounded history after 1,000 rapid updates: **`128`** entries retained (`maxHistoryEntries: 128`)
- Packed tarball sizes: `@intentlayer/core` **`15,318 B`**, `@intentlayer/dom` **`9,499 B`**, `@intentlayer/react` **`7,772 B`**

---

## Testing & Scripts

| Command | Purpose |
| --- | --- |
| `npm run verify` | Full verification: `build`, `typecheck`, `lint`, `test`, `verify:vanilla`, `e2e` |
| `npm run dev` | Start lab dev server on `http://127.0.0.1:5173` |
| `npm run build` | Build SDK packages and production lab app |
| `npm run typecheck` | Strict TypeScript checks across all packages, lab, and e2e |
| `npm run lint` | ESLint across all source and tests |
| `npm test` | Vitest unit and integration tests |
| `npm run baseline` | Reproduce the unprotected wrong-recipient tap across 40–500 ms delays |
| `npm run e2e` | 33 deterministic Playwright tests across Chromium, Firefox, and WebKit |
| `npm run e2e:sweep` | Real-time sweep exporting `artifacts/report.json` and `artifacts/report.html` |
| `npm run pack:sdk` | Build and pack `.tgz` artifacts into `artifacts/packages/` |
| `npm run verify:vanilla` | Install packed tarballs in an isolated temp dir and smoke-test them |
| `npm run bench` | Pure engine latency, bundle size, and history-bound benchmark |

---

## Privacy Boundary & Security

- **Local and ephemeral only**: processes only scoped `slotId`, opaque `actionId`, `enabled` flag, and viewport bounding boxes.
- **Zero telemetry**: verified in E2E tests that zero external network requests are made.
- **Never collects**: screenshots, keystroke contents, private messages, credentials, real transactions, or background activity outside registered regions.
- **No synthetic replay**: IntentLayer never synthesizes clicks or silently reroutes an activation.

---

## Known Limitations & Blind Spots

- **300 ms lookback is an engineering hypothesis**: swaps strictly older than `lookbackMs` before `pointerdown` are not caught by design.
- **Intentional fast taps**: tapping a newly arrived item immediately after a swap within `lookbackMs` triggers a review.
- **DOM blind spots**: CSS-transformed hit targets, embedded iframes, Shadow DOM, custom non-button controls without explicit registration, and changes outside registered regions.
- **Manual verification still required before critical production rollout**:
  - Real iOS Safari and Android Chrome touch testing on physical devices.
  - Real screen reader testing (NVDA, VoiceOver, TalkBack).
  - Real-user usability study to tune `lookbackMs` with consenting participants.

---

## Integration Checklist

- [ ] Use native `<button type="button">` elements.
- [ ] Assign stable `slotId` values and opaque `actionId` values.
- [ ] Route the final host operation exclusively through `onCommit`.
- [ ] Call `update`, `updateBatch`, or `syncSlots` synchronously whenever row identity changes.
- [ ] Render an accessible review dialog with `Cancel` focused first and `Escape` support (or use `<IntentReviewDialog />`).
- [ ] Never pass expected intent, scenario names, or ground truth into the SDK.
- [ ] Call `destroy()` on teardown.

---

## Roadmap

Planned optional extensions (kept intentionally out of the MVP):

- **A — Usability study mode**: opt-in local protocol measuring real human error vs. review friction.
- **B — Shadow-mode ML experiment**: compare logistic/tree baselines against deterministic rules only if consented real data justifies it.
- **C — Android / Jetpack Compose port**: shared JSON test vectors from `@intentlayer/core`.
- **D — Standalone CLI runner**: extract the Playwright helper into a reusable tool for any opted-in web app.

---

## Contributing & License

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for guidelines and [`BUILD_STATUS.md`](./BUILD_STATUS.md) for the live verification log.

Released under the [MIT License](./LICENSE).
