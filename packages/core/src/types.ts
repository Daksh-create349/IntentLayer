export type GuardState =
  | 'idle'
  | 'pressed'
  | 'awaiting_review'
  | 'committed'
  | 'cancelled';

export type DecisionKind = 'allow' | 'review' | 'cancel';

export type ReasonCode =
  | 'STABLE_TARGET'
  | 'STABLE_KEYBOARD_TARGET'
  | 'RECENT_SUBSTITUTION'
  | 'MID_PRESS_SUBSTITUTION'
  | 'SLOT_CHANGED_BACK'
  | 'FOCUS_TARGET_CHANGED'
  | 'NEW_TARGET_NO_HISTORY'
  | 'HISTORY_OVERFLOW'
  | 'POINTER_CANCELLED'
  | 'POINTER_DRAGGED'
  | 'VIEWPORT_SCROLLED'
  | 'VIEWPORT_INVALIDATED'
  | 'TARGET_REMOVED'
  | 'TARGET_DISABLED'
  | 'TARGET_UNREGISTERED'
  | 'UNKNOWN_POINTER'
  | 'PENDING_REVIEW_ACTIVE'
  | 'STALE_REVIEW_TOKEN'
  | 'REVIEW_EXPIRED'
  | 'REVIEW_ALREADY_CONSUMED'
  | 'REVIEW_REVISION_CHANGED'
  | 'REVIEW_CHOICE_INVALID'
  | 'USER_CANCELLED'
  | 'ENGINE_DESTROYED';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface SlotSnapshot {
  readonly timestamp: number;
  readonly revision: number;
  readonly slotId: string;
  readonly actionId: string;
  readonly enabled: boolean;
  readonly rect: Rect;
}

export interface ControlDescriptor {
  readonly slotId: string;
  readonly actionId: string;
  readonly enabled: boolean;
  readonly rect: Rect;
}

export interface ReviewOption {
  readonly slotId: string;
  readonly actionId: string;
  readonly enabled: boolean;
  readonly role: 'previous' | 'current' | 'pressed';
}

export interface PendingReview {
  readonly token: string;
  readonly revision: number;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly slotId: string | null;
  readonly previousActionId: string | null;
  readonly pressedActionId: string | null;
  readonly currentActionId: string | null;
  readonly observedActionIds: readonly string[];
  readonly reasons: readonly ReasonCode[];
  readonly options: readonly ReviewOption[];
  readonly trigger: 'pointer' | 'keyboard' | 'programmatic';
}

export interface Decision {
  readonly kind: DecisionKind;
  readonly state: GuardState;
  readonly reasons: readonly ReasonCode[];
  readonly timestamp: number;
  readonly revision: number;
  readonly slotId: string | null;
  readonly actionId: string | null;
  readonly previousActionId: string | null;
  readonly pendingReview: PendingReview | null;
  readonly historyInsufficient: boolean;
}

export type ResolutionStatus = 'committed' | 'cancelled' | 'rejected';

export interface ResolutionResult {
  readonly status: ResolutionStatus;
  readonly state: GuardState;
  readonly actionId: string | null;
  readonly slotId: string | null;
  readonly reasons: readonly ReasonCode[];
  readonly timestamp: number;
  readonly revision: number;
}

export interface EngineOptions {
  /** Injectable monotonic clock in milliseconds. */
  readonly now: () => number;
  /** Inclusive lookback window before pointerdown in milliseconds. Default: 300. */
  readonly lookbackMs?: number;
  /** Maximum number of change-point records kept per region. Default: 128. */
  readonly maxHistoryEntries?: number;
  /** Maximum age kept beyond the lookback window in milliseconds. Default: 5000. */
  readonly maxHistoryAgeMs?: number;
  /** Pointer movement threshold in CSS px before suppressing activation as drag. Default: 12. */
  readonly dragThresholdPx?: number;
  /** How long a pending review token stays valid in milliseconds. Default: 30000. */
  readonly reviewTtlMs?: number;
}

export interface PointerDownInput {
  readonly pointerId: number;
  readonly slotId: string;
  readonly point: Point;
  readonly pointerType?: string;
  readonly timestamp?: number;
}

export interface PointerMoveInput {
  readonly pointerId: number;
  readonly point: Point;
  readonly timestamp?: number;
}

export interface PointerUpInput {
  readonly pointerId: number;
  readonly slotId?: string;
  readonly point?: Point;
  readonly timestamp?: number;
}

export interface FocusInput {
  readonly slotId: string;
  readonly timestamp?: number;
}

export interface KeyboardActivationInput {
  readonly slotId: string;
  readonly timestamp?: number;
}

export interface ProgrammaticActivationInput {
  readonly slotId: string;
  readonly timestamp?: number;
}

export interface EngineEvent {
  readonly type:
    | 'register'
    | 'update'
    | 'remove'
    | 'scroll'
    | 'invalidate'
    | 'pointerdown'
    | 'pointercancel'
    | 'focus'
    | 'decision'
    | 'resolve'
    | 'destroy';
  readonly timestamp: number;
  readonly state: GuardState;
  readonly revision: number;
  readonly detail?: string;
}

export type EngineListener = (event: EngineEvent) => void;

export interface DecisionEngine {
  readonly getState: () => GuardState;
  readonly getRevision: () => number;
  readonly getPendingReview: () => PendingReview | null;
  readonly getControls: () => readonly ControlDescriptor[];
  readonly getHistorySize: () => number;
  readonly isHistoryInsufficient: () => boolean;
  readonly register: (control: ControlDescriptor, timestamp?: number) => number;
  readonly update: (control: ControlDescriptor, timestamp?: number) => number;
  readonly updateBatch: (controls: readonly ControlDescriptor[], timestamp?: number) => number;
  readonly remove: (slotId: string, timestamp?: number) => number;
  readonly recordFocus: (input: FocusInput) => void;
  readonly recordScroll: (timestamp?: number) => void;
  readonly invalidateViewport: (timestamp?: number) => void;
  readonly handlePointerDown: (input: PointerDownInput) => void;
  readonly handlePointerMove: (input: PointerMoveInput) => void;
  readonly handlePointerCancel: (pointerId: number, timestamp?: number) => void;
  readonly requestPointerActivation: (input: PointerUpInput) => Decision;
  readonly requestKeyboardActivation: (input: KeyboardActivationInput) => Decision;
  readonly requestProgrammaticActivation: (input: ProgrammaticActivationInput) => Decision;
  readonly resolve: (token: string, choice: { readonly type: 'confirm'; readonly actionId: string } | { readonly type: 'cancel' }, timestamp?: number) => ResolutionResult;
  readonly subscribe: (listener: EngineListener) => () => void;
  readonly destroy: (timestamp?: number) => void;
}
