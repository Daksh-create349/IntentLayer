import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  createGuard,
  type DomGuard,
  type GuardEventEntry,
  type GuardSnapshot,
  type RegisteredControlInput
} from '@intentlayer/dom';

export interface UseIntentGuardOptions {
  readonly lookbackMs?: number;
  readonly enabled?: boolean;
  readonly onCommit: (
    actionId: string,
    context: {
      readonly slotId: string;
      readonly source: 'direct' | 'review' | 'unprotected';
      readonly timestamp: number;
    }
  ) => void;
  readonly onEvent?: (event: GuardEventEntry) => void;
}

export interface UseIntentGuardResult {
  readonly guard: DomGuard | null;
  readonly snapshot: GuardSnapshot;
  readonly rootRef: (node: HTMLElement | null) => void;
  readonly registerSlot: (
    slotId: string,
    actionId: string,
    enabled?: boolean
  ) => (node: HTMLButtonElement | null) => void;
  readonly syncSlots: (
    slots: ReadonlyArray<{ slotId: string; actionId: string; enabled?: boolean }>
  ) => void;
  readonly confirm: (actionId: string) => void;
  readonly cancelReview: () => void;
}

const INITIAL_SNAPSHOT: GuardSnapshot = {
  state: 'idle',
  revision: 0,
  pendingReview: null,
  lastDecision: null,
  lastResolution: null,
  enabled: true
};

function snapshotsEquivalent(a: GuardSnapshot, b: GuardSnapshot): boolean {
  return (
    a.state === b.state &&
    a.enabled === b.enabled &&
    a.pendingReview?.token === b.pendingReview?.token &&
    a.pendingReview?.revision === b.pendingReview?.revision &&
    a.lastDecision === b.lastDecision &&
    a.lastResolution === b.lastResolution
  );
}

/**
 * Thin React hook wrapping `@intentlayer/dom` `createGuard`.
 * Uses `useLayoutEffect` to synchronize control identities before paint.
 */
export function useIntentGuard(options: UseIntentGuardOptions): UseIntentGuardResult {
  const onCommitRef = useRef(options.onCommit);
  const onEventRef = useRef(options.onEvent);
  onCommitRef.current = options.onCommit;
  onEventRef.current = options.onEvent;

  const rootNodeRef = useRef<HTMLElement | null>(null);
  const guardRef = useRef<DomGuard | null>(null);
  const slotElementsRef = useRef(new Map<string, HTMLButtonElement>());
  const slotMetaRef = useRef(new Map<string, { actionId: string; enabled: boolean }>());
  const slotCallbacksRef = useRef(new Map<string, (node: HTMLButtonElement | null) => void>());

  const [snapshot, setSnapshot] = useState<GuardSnapshot>(() => ({
    ...INITIAL_SNAPSHOT,
    enabled: options.enabled ?? true
  }));

  const enabledRef = useRef(options.enabled ?? true);
  const enabled = options.enabled ?? true;
  enabledRef.current = enabled;
  const lookbackMs = options.lookbackMs ?? 300;

  // Create and destroy guard cleanly across Strict Mode double mounts and lookback changes.
  useLayoutEffect(() => {
    const guard = createGuard({
      root: rootNodeRef.current,
      lookbackMs,
      enabled: enabledRef.current,
      onCommit: (actionId, ctx) => onCommitRef.current(actionId, ctx),
      onEvent: (ev) => onEventRef.current?.(ev)
    });
    guardRef.current = guard;

    const unsubscribe = guard.subscribe((next) => {
      setSnapshot((prev) => (snapshotsEquivalent(prev, next) ? prev : next));
    });

    // Re-register any slot nodes that already mounted before guard creation.
    const batch: RegisteredControlInput[] = [];
    for (const [slotId, element] of slotElementsRef.current.entries()) {
      const meta = slotMetaRef.current.get(slotId);
      if (meta) {
        batch.push({ slotId, actionId: meta.actionId, element, enabled: meta.enabled });
      }
    }
    if (batch.length > 0) {
      guard.updateBatch(batch);
    }

    return () => {
      unsubscribe();
      guard.destroy();
      if (guardRef.current === guard) {
        guardRef.current = null;
      }
    };
  }, [lookbackMs]);

  useEffect(() => {
    guardRef.current?.setEnabled(enabled);
  }, [enabled]);

  const rootRef = useCallback((node: HTMLElement | null) => {
    rootNodeRef.current = node;
  }, []);

  const registerSlot = useCallback(
    (slotId: string, actionId: string, slotEnabled = true) => {
      slotMetaRef.current.set(slotId, { actionId, enabled: slotEnabled });

      let cb = slotCallbacksRef.current.get(slotId);
      if (!cb) {
        cb = (node: HTMLButtonElement | null) => {
          if (node) {
            const meta = slotMetaRef.current.get(slotId);
            slotElementsRef.current.set(slotId, node);
            if (meta) {
              guardRef.current?.register({
                slotId,
                actionId: meta.actionId,
                element: node,
                enabled: meta.enabled
              });
            }
          } else {
            slotElementsRef.current.delete(slotId);
            guardRef.current?.unregister(slotId);
          }
        };
        slotCallbacksRef.current.set(slotId, cb);
      }
      return cb;
    },
    []
  );

  const syncSlots = useCallback(
    (slots: ReadonlyArray<{ slotId: string; actionId: string; enabled?: boolean }>) => {
      const batch: RegisteredControlInput[] = [];
      for (const slot of slots) {
        const meta = { actionId: slot.actionId, enabled: slot.enabled ?? true };
        slotMetaRef.current.set(slot.slotId, meta);
        const element = slotElementsRef.current.get(slot.slotId);
        if (element) {
          batch.push({
            slotId: slot.slotId,
            actionId: meta.actionId,
            element,
            enabled: meta.enabled
          });
        }
      }
      if (batch.length > 0) {
        guardRef.current?.updateBatch(batch);
      }
    },
    []
  );

  const confirm = useCallback((actionId: string) => {
    const pending = guardRef.current?.getPendingReview();
    if (!pending) return;
    guardRef.current?.resolve(pending.token, { type: 'confirm', actionId });
  }, []);

  const cancelReview = useCallback(() => {
    const pending = guardRef.current?.getPendingReview();
    if (!pending) return;
    guardRef.current?.resolve(pending.token, { type: 'cancel' });
  }, []);

  return {
    guard: guardRef.current,
    snapshot,
    rootRef,
    registerSlot,
    syncSlots,
    confirm,
    cancelReview
  };
}
