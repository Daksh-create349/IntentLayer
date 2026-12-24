// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGuard } from './guard.js';

function createClock(start = 1000) {
  let time = start;
  return {
    now: () => time,
    advance: (delta: number) => {
      time += delta;
    }
  };
}

function mockRect(el: HTMLElement, x: number, y: number, width: number, height: number): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
      x,
      y,
      width,
      height,
      toJSON: () => ({})
    })
  });
}

function dispatchPointer(
  el: HTMLElement,
  type: 'pointerdown' | 'pointerup' | 'pointercancel' | 'pointermove',
  init: { pointerId?: number; clientX?: number; clientY?: number; pointerType?: string } = {}
): void {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
  const ev = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 100,
    clientY: init.clientY ?? 120,
    button: 0
  });
  Object.defineProperty(ev, 'pointerId', { value: init.pointerId ?? 1 });
  Object.defineProperty(ev, 'pointerType', { value: init.pointerType ?? 'touch' });
  el.dispatchEvent(ev);
}

describe('createGuard (@intentlayer/dom)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('triggers review when same-geometry swap happens 25 ms before pointerdown', () => {
    const clock = createClock(1000);
    const commits: string[] = [];

    const row1 = document.createElement('button');
    row1.type = 'button';
    mockRect(row1, 20, 100, 320, 64);

    const row2 = document.createElement('button');
    row2.type = 'button';
    mockRect(row2, 20, 176, 320, 64);

    document.body.append(row1, row2);

    const guard = createGuard({
      now: clock.now,
      lookbackMs: 300,
      onCommit: (actionId) => commits.push(actionId)
    });

    guard.register({ slotId: 'slot-1', actionId: 'asha', element: row1 });
    guard.register({ slotId: 'slot-2', actionId: 'neha', element: row2 });

    // Swap 25 ms before pointerdown
    clock.advance(500);
    guard.updateBatch([
      { slotId: 'slot-1', actionId: 'neha', element: row1 },
      { slotId: 'slot-2', actionId: 'asha', element: row2 }
    ]);

    clock.advance(25);
    dispatchPointer(row1, 'pointerdown', { clientX: 150, clientY: 130 });
    clock.advance(20);
    dispatchPointer(row1, 'pointerup', { clientX: 150, clientY: 130 });

    expect(commits).toEqual([]);
    const pending = guard.getPendingReview();
    expect(pending).not.toBeNull();
    expect(pending?.previousActionId).toBe('asha');
    expect(pending?.currentActionId).toBe('neha');

    // Confirm Asha explicitly
    const res = guard.resolve(pending!.token, { type: 'confirm', actionId: 'asha' });
    expect(res.status).toBe('committed');
    expect(commits).toEqual(['asha']);

    // Duplicate confirm must not commit again
    const dup = guard.resolve(pending!.token, { type: 'confirm', actionId: 'asha' });
    expect(dup.status).toBe('rejected');
    expect(commits).toEqual(['asha']);

    guard.destroy();
  });

  it('catches a mid-press swap between pointerdown and pointerup', () => {
    const clock = createClock(1000);
    const commits: string[] = [];

    const row1 = document.createElement('button');
    row1.type = 'button';
    mockRect(row1, 20, 100, 320, 64);
    document.body.append(row1);

    const guard = createGuard({
      now: clock.now,
      onCommit: (actionId) => commits.push(actionId)
    });

    guard.register({ slotId: 'slot-1', actionId: 'asha', element: row1 });
    clock.advance(500);

    dispatchPointer(row1, 'pointerdown', { clientX: 150, clientY: 130 });
    clock.advance(15);
    guard.update({ slotId: 'slot-1', actionId: 'neha', element: row1 });
    clock.advance(15);
    dispatchPointer(row1, 'pointerup', { clientX: 150, clientY: 130 });

    expect(commits).toEqual([]);
    expect(guard.getPendingReview()?.reasons).toContain('MID_PRESS_SUBSTITUTION');

    guard.destroy();
  });

  it('commits a stable tap exactly once and ignores synthetic follow-up click', () => {
    const clock = createClock(1000);
    const commits: string[] = [];

    const row1 = document.createElement('button');
    row1.type = 'button';
    mockRect(row1, 20, 100, 320, 64);
    document.body.append(row1);

    const guard = createGuard({
      now: clock.now,
      onCommit: (actionId) => commits.push(actionId)
    });

    guard.register({ slotId: 'slot-1', actionId: 'asha', element: row1 });
    clock.advance(500);

    dispatchPointer(row1, 'pointerdown', { clientX: 150, clientY: 130 });
    clock.advance(20);
    dispatchPointer(row1, 'pointerup', { clientX: 150, clientY: 130 });
    // Browser dispatches synthetic click right after pointerup
    row1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    expect(commits).toEqual(['asha']);
    guard.destroy();
  });

  it('leaves unrelated buttons completely unaffected', () => {
    const clock = createClock(1000);
    const guardCommits: string[] = [];
    const unrelatedClicks = vi.fn();

    const guarded = document.createElement('button');
    guarded.type = 'button';
    mockRect(guarded, 20, 100, 320, 64);

    const unrelated = document.createElement('button');
    unrelated.type = 'button';
    unrelated.addEventListener('click', unrelatedClicks);
    document.body.append(guarded, unrelated);

    const guard = createGuard({
      now: clock.now,
      onCommit: (actionId) => guardCommits.push(actionId)
    });
    guard.register({ slotId: 'slot-1', actionId: 'asha', element: guarded });

    unrelated.click();
    expect(unrelatedClicks).toHaveBeenCalledTimes(1);
    expect(guardCommits).toEqual([]);
    expect(guard.getPendingReview()).toBeNull();

    guard.destroy();
  });

  it('handles destroy cleanly and prevents pending work after destroy', () => {
    const clock = createClock(1000);
    const commits: string[] = [];

    const row1 = document.createElement('button');
    row1.type = 'button';
    mockRect(row1, 20, 100, 320, 64);
    document.body.append(row1);

    const guard = createGuard({
      now: clock.now,
      onCommit: (actionId) => commits.push(actionId)
    });
    guard.register({ slotId: 'slot-1', actionId: 'asha', element: row1 });
    clock.advance(100);
    guard.update({ slotId: 'slot-1', actionId: 'neha', element: row1 });
    clock.advance(20);
    dispatchPointer(row1, 'pointerdown', { clientX: 150, clientY: 130 });
    clock.advance(10);
    dispatchPointer(row1, 'pointerup', { clientX: 150, clientY: 130 });
    const pending = guard.getPendingReview();
    expect(pending).not.toBeNull();

    guard.destroy();

    const res = guard.resolve(pending!.token, { type: 'confirm', actionId: 'asha' });
    expect(res.status).toBe('rejected');
    expect(commits).toEqual([]);
  });

  it('keeps two independent guards completely isolated on the same page', () => {
    const clock = createClock(1000);
    const commitsA: string[] = [];
    const commitsB: string[] = [];

    const btnA = document.createElement('button');
    btnA.type = 'button';
    mockRect(btnA, 20, 100, 200, 50);

    const btnB = document.createElement('button');
    btnB.type = 'button';
    mockRect(btnB, 20, 300, 200, 50);
    document.body.append(btnA, btnB);

    const guardA = createGuard({ now: clock.now, onCommit: (id) => commitsA.push(id) });
    const guardB = createGuard({ now: clock.now, onCommit: (id) => commitsB.push(id) });

    guardA.register({ slotId: 'a-1', actionId: 'action-a1', element: btnA });
    guardB.register({ slotId: 'b-1', actionId: 'action-b1', element: btnB });

    clock.advance(500);
    guardA.update({ slotId: 'a-1', actionId: 'action-a2', element: btnA });

    // B was untouched — must allow immediately
    clock.advance(20);
    dispatchPointer(btnB, 'pointerdown', { pointerId: 1, clientX: 80, clientY: 320 });
    dispatchPointer(btnB, 'pointerup', { pointerId: 1, clientX: 80, clientY: 320 });
    expect(commitsB).toEqual(['action-b1']);
    expect(guardB.getPendingReview()).toBeNull();

    // A was swapped — must trigger review
    dispatchPointer(btnA, 'pointerdown', { pointerId: 2, clientX: 80, clientY: 120 });
    dispatchPointer(btnA, 'pointerup', { pointerId: 2, clientX: 80, clientY: 120 });
    expect(commitsA).toEqual([]);
    expect(guardA.getPendingReview()).not.toBeNull();

    guardA.destroy();
    guardB.destroy();
  });

  it('survives 200 register/update/destroy cycles without runaway history or late commits', () => {
    const clock = createClock(1000);
    const commits: string[] = [];

    for (let i = 0; i < 200; i += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      mockRect(btn, 0, 0, 120, 48);
      document.body.append(btn);

      const guard = createGuard({
        now: clock.now,
        lookbackMs: 300,
        maxHistoryEntries: 16,
        onCommit: (id) => commits.push(id)
      });

      const unreg = guard.register({ slotId: 'slot-1', actionId: `a-${i}`, element: btn });
      clock.advance(10);
      guard.update({ slotId: 'slot-1', actionId: `b-${i}`, element: btn });
      unreg();
      guard.destroy();

      // Clicking after destroy must never commit.
      btn.click();
      btn.remove();
    }

    expect(commits).toEqual([]);
  });

  it('ignores visible text changes when the logical actionId stays identical', () => {
    const clock = createClock(1000);
    const commits: string[] = [];

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Asha';
    mockRect(btn, 20, 100, 320, 64);
    document.body.append(btn);

    const guard = createGuard({
      now: clock.now,
      lookbackMs: 300,
      onCommit: (id) => commits.push(id)
    });

    guard.register({ slotId: 'slot-1', actionId: 'contact-asha', element: btn });
    clock.advance(500);

    // Change only textContent, keep same actionId and geometry.
    btn.textContent = 'Asha (Online)';
    guard.update({ slotId: 'slot-1', actionId: 'contact-asha', element: btn });

    clock.advance(25);
    dispatchPointer(btn, 'pointerdown', { clientX: 120, clientY: 130 });
    clock.advance(15);
    dispatchPointer(btn, 'pointerup', { clientX: 120, clientY: 130 });

    expect(guard.getPendingReview()).toBeNull();
    expect(commits).toEqual(['contact-asha']);
    guard.destroy();
  });
});
