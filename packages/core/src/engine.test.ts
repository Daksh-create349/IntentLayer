import { describe, expect, it } from 'vitest';
import { createDecisionEngine } from './engine.js';
import type { ControlDescriptor, Rect } from './types.js';

function createClock(start = 1000) {
  let time = start;
  return {
    now: () => time,
    set: (next: number) => {
      time = next;
    },
    advance: (delta: number) => {
      time += delta;
    }
  };
}

const ROW_1: Rect = { x: 20, y: 100, width: 320, height: 64 };
const ROW_2: Rect = { x: 20, y: 176, width: 320, height: 64 };
const CENTER_1 = { x: 180, y: 132 };
const CENTER_2 = { x: 180, y: 208 };

function row1(actionId: string, enabled = true, rect: Rect = ROW_1): ControlDescriptor {
  return { slotId: 'slot-1', actionId, enabled, rect };
}

function row2(actionId: string, enabled = true, rect: Rect = ROW_2): ControlDescriptor {
  return { slotId: 'slot-2', actionId, enabled, rect };
}

describe('createDecisionEngine', () => {
  it('enforces the inclusive 300 ms lookback boundary (299, 300, 301 ms)', () => {
    const cases: Array<{ delta: number; expectKind: 'review' | 'allow' }> = [
      { delta: 299, expectKind: 'review' },
      { delta: 300, expectKind: 'review' },
      { delta: 301, expectKind: 'allow' }
    ];

    for (const { delta, expectKind } of cases) {
      const clock = createClock(1000);
      const engine = createDecisionEngine({ now: clock.now, lookbackMs: 300 });
      engine.register(row1('action-a'), 1000);
      engine.register(row2('action-b'), 1000);

      // Swap at t = 1500
      clock.set(1500);
      engine.updateBatch([row1('action-b'), row2('action-a')], 1500);

      // Press at t = 1500 + delta
      clock.set(1500 + delta);
      engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
      clock.advance(20);
      const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

      expect(decision.kind, `delta=${delta}ms`).toBe(expectKind);
      if (expectKind === 'review') {
        expect(decision.reasons).toContain('RECENT_SUBSTITUTION');
        expect(decision.previousActionId).toBe('action-a');
        expect(decision.actionId).toBe('action-b');
        expect(engine.getState()).toBe('awaiting_review');
      } else {
        expect(decision.reasons).toEqual(['STABLE_TARGET']);
        expect(decision.actionId).toBe('action-b');
        expect(engine.getState()).toBe('committed');
      }
    }
  });

  it('allows stable controls and ignores changes elsewhere', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));
    engine.register(row2('action-b'));

    // Change only row 2 well within lookback
    clock.advance(100);
    engine.update(row2('action-c'));

    clock.advance(50);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(30);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    expect(decision.kind).toBe('allow');
    expect(decision.actionId).toBe('action-a');
    expect(decision.reasons).toEqual(['STABLE_TARGET']);
  });

  it('does not treat a stable logical ID update (e.g., label change) as a swap', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));
    const revBefore = engine.getRevision();

    // Host re-syncs with same slotId, actionId, enabled, rect (only label changed in UI)
    clock.advance(50);
    const revAfter = engine.update(row1('action-a'));
    expect(revAfter).toBe(revBefore);

    clock.advance(20);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(15);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(decision.kind).toBe('allow');
    expect(decision.actionId).toBe('action-a');
  });

  it('detects mid-press A -> B -> A change back', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));

    clock.advance(500);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    clock.advance(20);
    engine.update(row1('action-b'));
    clock.advance(20);
    engine.update(row1('action-a'));

    clock.advance(20);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(decision.kind).toBe('review');
    expect(decision.reasons).toContain('SLOT_CHANGED_BACK');
    expect(decision.pendingReview?.observedActionIds).toEqual(['action-a', 'action-b']);
  });

  it('detects pre-press A -> B -> A within lookback', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now, lookbackMs: 300 });
    engine.register(row1('action-a'));

    clock.set(1500);
    engine.update(row1('action-b'));
    clock.set(1550);
    engine.update(row1('action-a'));

    clock.set(1600);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(20);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    expect(decision.kind).toBe('review');
    expect(decision.reasons).toContain('SLOT_CHANGED_BACK');
  });

  it('distinguishes repeated labels with distinct opaque actionIds', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    // Core only sees opaque IDs; two different IDs with identical UI labels are distinct.
    engine.register(row1('contact-101'));
    clock.advance(100);
    engine.update(row1('contact-202'));

    clock.advance(50);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    expect(decision.kind).toBe('review');
    expect(decision.reasons).toContain('RECENT_SUBSTITUTION');
    expect(decision.previousActionId).toBe('contact-101');
    expect(decision.actionId).toBe('contact-202');
  });

  it('cancels on disappeared or disabled target', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));

    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(30);
    engine.remove('slot-1');
    const removedDecision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(removedDecision.kind).toBe('cancel');
    expect(removedDecision.reasons).toContain('TARGET_REMOVED');

    engine.register(row1('action-a', true));
    engine.handlePointerDown({ pointerId: 2, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(30);
    engine.update(row1('action-a', false));
    const disabledDecision = engine.requestPointerActivation({ pointerId: 2, slotId: 'slot-1', point: CENTER_1 });
    expect(disabledDecision.kind).toBe('cancel');
    expect(disabledDecision.reasons).toContain('TARGET_DISABLED');
  });

  it('marks history overflow explicitly when bounded history evicts inside lookback', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({
      now: clock.now,
      lookbackMs: 300,
      maxHistoryEntries: 4
    });
    engine.register(row1('action-0'));
    for (let i = 1; i <= 10; i += 1) {
      clock.advance(10);
      engine.update(row1(`action-${i}`));
    }

    expect(engine.isHistoryInsufficient()).toBe(true);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    expect(decision.kind).toBe('review');
    expect(decision.historyInsufficient).toBe(true);
    expect(decision.reasons).toContain('HISTORY_OVERFLOW');
  });

  it('keeps press evidence across a long press longer than lookbackMs', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now, lookbackMs: 300 });
    engine.register(row1('action-a'));

    clock.set(1500);
    engine.update(row1('action-b'));

    // Press within lookback (100 ms after swap)
    clock.set(1600);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    // Hold for 1200 ms (way longer than 300 ms lookback)
    clock.advance(1200);
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });

    expect(decision.kind).toBe('review');
    expect(decision.reasons).toContain('RECENT_SUBSTITUTION');
  });

  it('does not confuse simultaneous pointer IDs', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));
    engine.register(row2('action-b'));

    engine.handlePointerDown({ pointerId: 10, slotId: 'slot-1', point: CENTER_1 });
    engine.handlePointerDown({ pointerId: 20, slotId: 'slot-2', point: CENTER_2 });

    // Cancel pointer 10; pointer 20 must remain valid.
    engine.handlePointerCancel(10);
    const p1 = engine.requestPointerActivation({ pointerId: 10, slotId: 'slot-1', point: CENTER_1 });
    expect(p1.kind).toBe('cancel');
    expect(p1.reasons).toContain('UNKNOWN_POINTER');

    const p2 = engine.requestPointerActivation({ pointerId: 20, slotId: 'slot-2', point: CENTER_2 });
    expect(p2.kind).toBe('allow');
    expect(p2.actionId).toBe('action-b');
  });

  it('suppresses accidental activation after drag or scroll', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now, dragThresholdPx: 12 });
    engine.register(row1('action-a'));

    // Drag
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    engine.handlePointerMove({ pointerId: 1, point: { x: CENTER_1.x + 25, y: CENTER_1.y } });
    const dragDecision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(dragDecision.kind).toBe('cancel');
    expect(dragDecision.reasons).toContain('POINTER_DRAGGED');

    // Scroll
    engine.handlePointerDown({ pointerId: 2, slotId: 'slot-1', point: CENTER_1 });
    engine.recordScroll();
    const scrollDecision = engine.requestPointerActivation({ pointerId: 2, slotId: 'slot-1', point: CENTER_1 });
    expect(scrollDecision.kind).toBe('cancel');
    expect(scrollDecision.reasons).toContain('VIEWPORT_SCROLLED');
  });

  it('handles keyboard activation with focus history and allows stable accessible activation', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));

    engine.recordFocus({ slotId: 'slot-1' });
    const stable = engine.requestKeyboardActivation({ slotId: 'slot-1' });
    expect(stable.kind).toBe('allow');
    expect(stable.reasons).toEqual(['STABLE_KEYBOARD_TARGET']);
    expect(stable.actionId).toBe('action-a');

    // Swap after focus
    engine.recordFocus({ slotId: 'slot-1' });
    clock.advance(50);
    engine.update(row1('action-b'));
    const changed = engine.requestKeyboardActivation({ slotId: 'slot-1' });
    expect(changed.kind).toBe('review');
    expect(changed.reasons).toContain('FOCUS_TARGET_CHANGED');
    expect(changed.previousActionId).toBe('action-a');
    expect(changed.actionId).toBe('action-b');
  });

  it('handles new target with no earlier history distinctly from known replacement', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });

    // User presses at an empty coordinate before any control existed there.
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-new', point: { x: 50, y: 50 } });
    clock.advance(20);
    engine.register({ slotId: 'slot-new', actionId: 'action-new', enabled: true, rect: { x: 10, y: 10, width: 100, height: 80 } });
    const decision = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-new', point: { x: 50, y: 50 } });

    expect(decision.kind).toBe('review');
    expect(decision.reasons).toContain('NEW_TARGET_NO_HISTORY');
    expect(decision.reasons).not.toContain('RECENT_SUBSTITUTION');
  });

  it('enforces single-use review token, revision revalidation, expiry, and duplicate rejection', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now, reviewTtlMs: 5000 });
    engine.register(row1('action-a'));
    engine.register(row2('action-b'));

    clock.advance(100);
    engine.updateBatch([row1('action-b'), row2('action-a')]);

    clock.advance(50);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const review = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(review.kind).toBe('review');
    const token = review.pendingReview!.token;

    // Confirm valid choice
    const confirmed = engine.resolve(token, { type: 'confirm', actionId: 'action-a' });
    expect(confirmed.status).toBe('committed');
    expect(confirmed.actionId).toBe('action-a');

    // Duplicate callback does nothing
    const dup = engine.resolve(token, { type: 'confirm', actionId: 'action-a' });
    expect(dup.status).toBe('rejected');
    expect(dup.reasons).toContain('REVIEW_ALREADY_CONSUMED');

    // Revision changed during pending review invalidates confirmation
    clock.advance(100);
    engine.updateBatch([row1('action-a'), row2('action-b')]);
    clock.advance(20);
    engine.handlePointerDown({ pointerId: 2, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const review2 = engine.requestPointerActivation({ pointerId: 2, slotId: 'slot-1', point: CENTER_1 });
    const token2 = review2.pendingReview!.token;

    engine.update(row1('action-c'));
    const stale = engine.resolve(token2, { type: 'confirm', actionId: 'action-a' });
    expect(stale.status).toBe('rejected');
    expect(stale.reasons).toContain('REVIEW_REVISION_CHANGED');

    // Expired token
    clock.advance(100);
    engine.update(row1('action-d'));
    engine.handlePointerDown({ pointerId: 3, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const review3 = engine.requestPointerActivation({ pointerId: 3, slotId: 'slot-1', point: CENTER_1 });
    const token3 = review3.pendingReview!.token;

    clock.advance(6000);
    const expired = engine.resolve(token3, { type: 'confirm', actionId: 'action-d' });
    expect(expired.status).toBe('rejected');
    expect(expired.reasons).toContain('REVIEW_EXPIRED');
  });

  it('rejects new activations while a review is pending and supports cancel at review', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));
    engine.register(row2('action-b'));

    clock.advance(100);
    engine.updateBatch([row1('action-b'), row2('action-a')]);
    clock.advance(50);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const review = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(review.kind).toBe('review');

    // Attempt second activation while pending
    const blocked = engine.requestKeyboardActivation({ slotId: 'slot-1' });
    expect(blocked.kind).toBe('cancel');
    expect(blocked.reasons).toContain('PENDING_REVIEW_ACTIVE');

    // Cancel clears pending review
    const cancelled = engine.resolve(review.pendingReview!.token, { type: 'cancel' });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.actionId).toBeNull();
    expect(engine.getPendingReview()).toBeNull();
  });

  it('allows valid review confirmation after geometry-only shift while still rejecting identity changes', () => {
    const clock = createClock(1000);
    const engine = createDecisionEngine({ now: clock.now });
    engine.register(row1('action-a'));
    engine.register(row2('action-b'));

    clock.advance(100);
    engine.updateBatch([row1('action-b'), row2('action-a')]);
    clock.advance(50);
    engine.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    clock.advance(10);
    const review = engine.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: CENTER_1 });
    expect(review.kind).toBe('review');

    // Geometry-only shift (same slotId, actionId, enabled; rect moved 4px)
    engine.update(row1('action-b', true, { x: 20, y: 104, width: 320, height: 64 }));
    const confirmed = engine.resolve(review.pendingReview!.token, { type: 'confirm', actionId: 'action-a' });
    expect(confirmed.status).toBe('committed');
    expect(confirmed.actionId).toBe('action-a');
  });
});
