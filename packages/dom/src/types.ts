import type {
  Decision,
  GuardState,
  PendingReview,
  ReasonCode,
  ResolutionResult
} from '@intentlayer/core';

export interface RegisteredControlInput {
  readonly slotId: string;
  readonly actionId: string;
  readonly element: HTMLElement;
  readonly enabled?: boolean;
}

export interface GuardSnapshot {
  readonly state: GuardState;
  readonly revision: number;
  readonly pendingReview: PendingReview | null;
  readonly lastDecision: Decision | null;
  readonly lastResolution: ResolutionResult | null;
  readonly enabled: boolean;
}

export type GuardSubscriber = (snapshot: GuardSnapshot) => void;

export interface GuardEventEntry {
  readonly timestamp: number;
  readonly kind: 'register' | 'update' | 'remove' | 'scroll' | 'resize' | 'pointerdown' | 'pointercancel' | 'focus' | 'decision' | 'resolve' | 'commit' | 'cancel' | 'destroy';
  readonly slotId?: string;
  readonly actionId?: string;
  readonly previousActionId?: string | null;
  readonly reasons?: readonly ReasonCode[];
  readonly detail?: string;
}

export interface DomGuardOptions {
  /** Root container element scoping MutationObserver/ResizeObserver. Optional. */
  readonly root?: HTMLElement | null;
  /** Monotonic clock in ms. Default: () => performance.now(). */
  readonly now?: () => number;
  /** Lookback window before pointerdown in ms. Default: 300. */
  readonly lookbackMs?: number;
  /** Maximum history entries kept in the region engine. Default: 128. */
  readonly maxHistoryEntries?: number;
  /** Drag movement threshold in CSS px. Default: 12. */
  readonly dragThresholdPx?: number;
  /** Review TTL in ms. Default: 30000. */
  readonly reviewTtlMs?: number;
  /** When false, activations pass directly to onCommit with validated current actionId. Default: true. */
  readonly enabled?: boolean;
  /** Single authoritative host callback executed only after allow or explicit valid confirmation. */
  readonly onCommit: (actionId: string, context: { readonly slotId: string; readonly source: 'direct' | 'review' | 'unprotected'; readonly timestamp: number }) => void;
  /** Optional listener for structured guard events (useful for timelines and tests). */
  readonly onEvent?: (event: GuardEventEntry) => void;
}

export interface DomGuard {
  readonly register: (input: RegisteredControlInput) => () => void;
  readonly update: (input: RegisteredControlInput) => void;
  readonly updateBatch: (inputs: readonly RegisteredControlInput[]) => void;
  readonly unregister: (slotId: string) => void;
  readonly setEnabled: (enabled: boolean) => void;
  readonly isEnabled: () => boolean;
  readonly syncGeometry: () => void;
  readonly requestActivation: (slotId: string, trigger?: 'pointer' | 'keyboard' | 'programmatic') => Decision;
  readonly resolve: (
    token: string,
    choice: { readonly type: 'confirm'; readonly actionId: string } | { readonly type: 'cancel' }
  ) => ResolutionResult;
  readonly getSnapshot: () => GuardSnapshot;
  readonly getPendingReview: () => PendingReview | null;
  readonly getRegisteredActionId: (slotId: string) => string | null;
  readonly subscribe: (subscriber: GuardSubscriber) => () => void;
  readonly destroy: () => void;
}
