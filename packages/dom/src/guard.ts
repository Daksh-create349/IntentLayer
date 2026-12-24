import {
  createDecisionEngine,
  type ControlDescriptor,
  type Decision,
  type PendingReview,
  type Rect,
  type ResolutionResult
} from '@intentlayer/core';
import type {
  DomGuard,
  DomGuardOptions,
  GuardEventEntry,
  GuardSnapshot,
  GuardSubscriber,
  RegisteredControlInput
} from './types.js';

interface RegisteredEntry {
  slotId: string;
  actionId: string;
  element: HTMLElement;
  enabled: boolean;
  cleanupListeners: () => void;
}

function readViewportRect(element: HTMLElement): Rect {
  const domRect = element.getBoundingClientRect();
  return {
    x: domRect.left,
    y: domRect.top,
    width: domRect.width,
    height: domRect.height
  };
}

function isElementEnabled(element: HTMLElement, explicit?: boolean): boolean {
  if (explicit === false) return false;
  if ('disabled' in element && Boolean((element as HTMLButtonElement).disabled)) {
    return false;
  }
  if (element.getAttribute('aria-disabled') === 'true') {
    return false;
  }
  return true;
}

/**
 * Creates a scoped DOM guard around explicitly registered native controls.
 *
 * Host integration is authoritative: DOM mutations alone cannot reveal
 * changed JavaScript callbacks or logical recipient identity.
 */
export function createGuard(options: DomGuardOptions): DomGuard {
  const clock = options.now ?? (() => performance.now());
  const engine = createDecisionEngine({
    now: clock,
    lookbackMs: options.lookbackMs,
    maxHistoryEntries: options.maxHistoryEntries,
    dragThresholdPx: options.dragThresholdPx,
    reviewTtlMs: options.reviewTtlMs
  });

  let guardEnabled = options.enabled ?? true;
  let destroyed = false;
  let lastDecision: Decision | null = null;
  let lastResolution: ResolutionResult | null = null;
  let geometryRafId: number | null = null;
  // Prevents duplicate pointerup + synthetic click handling for the same activation.
  const recentPointerCommit = new Map<string, number>();

  const entries = new Map<string, RegisteredEntry>();
  const subscribers = new Set<GuardSubscriber>();

  const emitEvent = (entry: GuardEventEntry): void => {
    options.onEvent?.(entry);
  };

  const getSnapshot = (): GuardSnapshot => ({
    state: engine.getState(),
    revision: engine.getRevision(),
    pendingReview: engine.getPendingReview(),
    lastDecision,
    lastResolution,
    enabled: guardEnabled
  });

  const notifySubscribers = (): void => {
    const snap = getSnapshot();
    for (const sub of subscribers) {
      sub(snap);
    }
  };

  const toDescriptor = (entry: RegisteredEntry): ControlDescriptor => ({
    slotId: entry.slotId,
    actionId: entry.actionId,
    enabled: isElementEnabled(entry.element, entry.enabled),
    rect: readViewportRect(entry.element)
  });

  const syncGeometry = (): void => {
    if (destroyed || entries.size === 0) return;
    const descriptors: ControlDescriptor[] = [];
    for (const entry of entries.values()) {
      descriptors.push(toDescriptor(entry));
    }
    const prevRev = engine.getRevision();
    const nextRev = engine.updateBatch(descriptors, clock());
    if (nextRev !== prevRev) {
      notifySubscribers();
    }
  };

  const scheduleGeometrySync = (): void => {
    if (destroyed || geometryRafId !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      geometryRafId = requestAnimationFrame(() => {
        geometryRafId = null;
        syncGeometry();
      });
    } else {
      syncGeometry();
    }
  };

  const handleGlobalScroll = (): void => {
    if (destroyed) return;
    engine.recordScroll(clock());
    emitEvent({ timestamp: clock(), kind: 'scroll' });
    scheduleGeometrySync();
  };

  const handleGlobalResize = (): void => {
    if (destroyed) return;
    engine.invalidateViewport(clock());
    emitEvent({ timestamp: clock(), kind: 'resize' });
    scheduleGeometrySync();
  };

  // Only observe inside the scoped root if provided; otherwise observe registered elements individually.
  let mutationObserver: MutationObserver | null = null;
  let resizeObserver: ResizeObserver | null = null;

  if (typeof MutationObserver !== 'undefined' && options.root) {
    mutationObserver = new MutationObserver(() => {
      scheduleGeometrySync();
    });
    mutationObserver.observe(options.root, {
      attributes: true,
      attributeFilter: ['disabled', 'aria-disabled', 'class', 'style'],
      childList: true,
      subtree: true
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      scheduleGeometrySync();
    });
    if (options.root) {
      resizeObserver.observe(options.root);
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', handleGlobalScroll, { capture: true, passive: true });
    window.addEventListener('resize', handleGlobalResize, { passive: true });
  }

  const commitVerified = (
    actionId: string,
    slotId: string,
    source: 'direct' | 'review' | 'unprotected',
    timestamp: number
  ): void => {
    emitEvent({
      timestamp,
      kind: 'commit',
      slotId,
      actionId,
      detail: source
    });
    options.onCommit(actionId, { slotId, source, timestamp });
  };

  const handleDecision = (decision: Decision): Decision => {
    lastDecision = decision;
    emitEvent({
      timestamp: decision.timestamp,
      kind: 'decision',
      slotId: decision.slotId ?? undefined,
      actionId: decision.actionId ?? undefined,
      previousActionId: decision.previousActionId,
      reasons: decision.reasons,
      detail: decision.kind
    });

    if (decision.kind === 'allow' && decision.actionId && decision.slotId) {
      commitVerified(decision.actionId, decision.slotId, 'direct', decision.timestamp);
    }

    notifySubscribers();
    return decision;
  };

  const attachElementListeners = (entry: RegisteredEntry): (() => void) => {
    const { element, slotId } = entry;

    const onPointerDown = (ev: PointerEvent): void => {
      if (destroyed) return;
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      // Ensure latest geometry right before recording press snapshot.
      const desc = toDescriptor(entry);
      engine.update(desc, clock());
      engine.handlePointerDown({
        pointerId: ev.pointerId,
        slotId,
        point: { x: ev.clientX, y: ev.clientY },
        pointerType: ev.pointerType,
        timestamp: clock()
      });
      emitEvent({
        timestamp: clock(),
        kind: 'pointerdown',
        slotId,
        actionId: entry.actionId,
        detail: ev.pointerType
      });
      notifySubscribers();
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (destroyed) return;
      engine.handlePointerMove({
        pointerId: ev.pointerId,
        point: { x: ev.clientX, y: ev.clientY },
        timestamp: clock()
      });
    };

    const onPointerCancel = (ev: PointerEvent): void => {
      if (destroyed) return;
      engine.handlePointerCancel(ev.pointerId, clock());
      emitEvent({
        timestamp: clock(),
        kind: 'pointercancel',
        slotId,
        actionId: entry.actionId
      });
      notifySubscribers();
    };

    const onPointerUp = (ev: PointerEvent): void => {
      if (destroyed) return;
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const nowMs = clock();

      if (!guardEnabled) {
        const desc = toDescriptor(entry);
        recentPointerCommit.set(slotId, nowMs);
        if (desc.enabled) {
          commitVerified(desc.actionId, slotId, 'unprotected', nowMs);
        }
        return;
      }

      // Immediately revalidate live descriptor on activation.
      engine.update(toDescriptor(entry), nowMs);
      recentPointerCommit.set(slotId, nowMs);
      const decision = engine.requestPointerActivation({
        pointerId: ev.pointerId,
        slotId,
        point: { x: ev.clientX, y: ev.clientY },
        timestamp: nowMs
      });
      handleDecision(decision);
    };

    const onFocus = (): void => {
      if (destroyed) return;
      engine.update(toDescriptor(entry), clock());
      engine.recordFocus({ slotId, timestamp: clock() });
      emitEvent({
        timestamp: clock(),
        kind: 'focus',
        slotId,
        actionId: entry.actionId
      });
    };

    const onClick = (ev: MouseEvent): void => {
      if (destroyed) return;
      const nowMs = clock();
      const lastPtr = recentPointerCommit.get(slotId);
      // Suppress synthetic click immediately following pointerup for the same slot.
      if (lastPtr !== undefined && nowMs - lastPtr < 450 && ev.detail > 0) {
        recentPointerCommit.delete(slotId);
        return;
      }

      if (!guardEnabled) {
        const desc = toDescriptor(entry);
        if (desc.enabled) {
          commitVerified(desc.actionId, slotId, 'unprotected', nowMs);
        }
        return;
      }

      engine.update(toDescriptor(entry), nowMs);
      const decision =
        ev.detail === 0
          ? engine.requestKeyboardActivation({ slotId, timestamp: nowMs })
          : engine.requestProgrammaticActivation({ slotId, timestamp: nowMs });
      handleDecision(decision);
    };

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointercancel', onPointerCancel);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('focus', onFocus);
    element.addEventListener('click', onClick);

    if (resizeObserver) {
      resizeObserver.observe(element);
    }

    return () => {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointercancel', onPointerCancel);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('focus', onFocus);
      element.removeEventListener('click', onClick);
      if (resizeObserver) {
        resizeObserver.unobserve(element);
      }
    };
  };

  const register = (input: RegisteredControlInput): (() => void) => {
    if (destroyed) {
      return () => undefined;
    }

    const existing = entries.get(input.slotId);
    if (existing) {
      // Prevent double listener attachment during React Strict Mode or repeated registration.
      const elementChanged = existing.element !== input.element;
      existing.actionId = input.actionId;
      existing.enabled = input.enabled ?? true;
      if (elementChanged) {
        existing.cleanupListeners();
        existing.element = input.element;
        existing.cleanupListeners = attachElementListeners(existing);
      }
      engine.update(toDescriptor(existing), clock());
      emitEvent({
        timestamp: clock(),
        kind: 'update',
        slotId: input.slotId,
        actionId: input.actionId
      });
      notifySubscribers();
      return () => unregister(input.slotId);
    }

    const entry: RegisteredEntry = {
      slotId: input.slotId,
      actionId: input.actionId,
      element: input.element,
      enabled: input.enabled ?? true,
      cleanupListeners: () => undefined
    };
    entry.cleanupListeners = attachElementListeners(entry);
    entries.set(input.slotId, entry);

    engine.register(toDescriptor(entry), clock());
    emitEvent({
      timestamp: clock(),
      kind: 'register',
      slotId: input.slotId,
      actionId: input.actionId
    });
    notifySubscribers();

    return () => unregister(input.slotId);
  };

  const update = (input: RegisteredControlInput): void => {
    if (destroyed) return;
    register(input);
  };

  const updateBatch = (inputs: readonly RegisteredControlInput[]): void => {
    if (destroyed || inputs.length === 0) return;
    const timestamp = clock();
    const descriptors: ControlDescriptor[] = [];

    for (const input of inputs) {
      const existing = entries.get(input.slotId);
      if (existing) {
        const elementChanged = existing.element !== input.element;
        existing.actionId = input.actionId;
        existing.enabled = input.enabled ?? true;
        if (elementChanged) {
          existing.cleanupListeners();
          existing.element = input.element;
          existing.cleanupListeners = attachElementListeners(existing);
        }
        descriptors.push(toDescriptor(existing));
      } else {
        const entry: RegisteredEntry = {
          slotId: input.slotId,
          actionId: input.actionId,
          element: input.element,
          enabled: input.enabled ?? true,
          cleanupListeners: () => undefined
        };
        entry.cleanupListeners = attachElementListeners(entry);
        entries.set(input.slotId, entry);
        descriptors.push(toDescriptor(entry));
      }
    }

    engine.updateBatch(descriptors, timestamp);
    for (const input of inputs) {
      emitEvent({
        timestamp,
        kind: 'update',
        slotId: input.slotId,
        actionId: input.actionId
      });
    }
    notifySubscribers();
  };

  const unregister = (slotId: string): void => {
    if (destroyed) return;
    const entry = entries.get(slotId);
    if (!entry) return;
    entry.cleanupListeners();
    entries.delete(slotId);
    recentPointerCommit.delete(slotId);
    engine.remove(slotId, clock());
    emitEvent({ timestamp: clock(), kind: 'remove', slotId });
    notifySubscribers();
  };

  const requestActivation = (
    slotId: string,
    trigger: 'pointer' | 'keyboard' | 'programmatic' = 'programmatic'
  ): Decision => {
    const nowMs = clock();
    const entry = entries.get(slotId);
    if (entry) {
      engine.update(toDescriptor(entry), nowMs);
    }

    if (!guardEnabled) {
      if (entry && isElementEnabled(entry.element, entry.enabled)) {
        commitVerified(entry.actionId, slotId, 'unprotected', nowMs);
      }
      const synthetic: Decision = {
        kind: entry ? 'allow' : 'cancel',
        state: entry ? 'committed' : 'cancelled',
        reasons: [entry ? 'STABLE_TARGET' : 'TARGET_UNREGISTERED'],
        timestamp: nowMs,
        revision: engine.getRevision(),
        slotId,
        actionId: entry?.actionId ?? null,
        previousActionId: null,
        pendingReview: null,
        historyInsufficient: false
      };
      lastDecision = synthetic;
      notifySubscribers();
      return synthetic;
    }

    const decision =
      trigger === 'keyboard'
        ? engine.requestKeyboardActivation({ slotId, timestamp: nowMs })
        : engine.requestProgrammaticActivation({ slotId, timestamp: nowMs });
    return handleDecision(decision);
  };

  const resolve = (
    token: string,
    choice: { readonly type: 'confirm'; readonly actionId: string } | { readonly type: 'cancel' }
  ): ResolutionResult => {
    const result = engine.resolve(token, choice, clock());
    lastResolution = result;
    emitEvent({
      timestamp: result.timestamp,
      kind: 'resolve',
      slotId: result.slotId ?? undefined,
      actionId: result.actionId ?? undefined,
      reasons: result.reasons,
      detail: result.status
    });

    if (result.status === 'committed' && result.actionId && result.slotId) {
      commitVerified(result.actionId, result.slotId, 'review', result.timestamp);
    } else if (result.status === 'cancelled') {
      emitEvent({
        timestamp: result.timestamp,
        kind: 'cancel',
        slotId: result.slotId ?? undefined,
        reasons: result.reasons
      });
    }

    notifySubscribers();
    return result;
  };

  const setEnabled = (enabled: boolean): void => {
    guardEnabled = enabled;
    notifySubscribers();
  };

  const subscribe = (subscriber: GuardSubscriber): (() => void) => {
    subscribers.add(subscriber);
    subscriber(getSnapshot());
    return () => {
      subscribers.delete(subscriber);
    };
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    if (geometryRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(geometryRafId);
      geometryRafId = null;
    }
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', handleGlobalScroll, { capture: true });
      window.removeEventListener('resize', handleGlobalResize);
    }
    for (const entry of entries.values()) {
      entry.cleanupListeners();
    }
    entries.clear();
    recentPointerCommit.clear();
    engine.destroy(clock());
    emitEvent({ timestamp: clock(), kind: 'destroy' });
    subscribers.clear();
  };

  return {
    register,
    update,
    updateBatch,
    unregister,
    setEnabled,
    isEnabled: () => guardEnabled,
    syncGeometry,
    requestActivation,
    resolve,
    getSnapshot,
    getPendingReview: (): PendingReview | null => engine.getPendingReview(),
    getRegisteredActionId: (slotId: string) => entries.get(slotId)?.actionId ?? null,
    subscribe,
    destroy
  };
}
