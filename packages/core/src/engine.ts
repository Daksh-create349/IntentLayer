import { RegionHistory, pointInRect, rectsEqual } from './history.js';
import type {
  ControlDescriptor,
  Decision,
  DecisionEngine,
  EngineEvent,
  EngineListener,
  EngineOptions,
  FocusInput,
  GuardState,
  KeyboardActivationInput,
  PendingReview,
  Point,
  PointerDownInput,
  PointerMoveInput,
  PointerUpInput,
  ProgrammaticActivationInput,
  ReasonCode,
  ResolutionResult,
  ReviewOption
} from './types.js';

interface ActivePointer {
  readonly pointerId: number;
  readonly slotId: string;
  readonly startPoint: Point;
  readonly pressedAt: number;
  readonly pressedRevision: number;
  readonly pressedActionId: string | null;
  readonly pressedEnabled: boolean;
  readonly lookbackActionIds: string[];
  readonly hadHistoryAtPoint: boolean;
  readonly historyOverflowed: boolean;
  readonly midPressActionIds: string[];
  readonly pointerType: string;
  dragged: boolean;
  scrolled: boolean;
  invalidated: boolean;
  cancelled: boolean;
}

interface FocusRecord {
  readonly slotId: string;
  readonly actionId: string;
  readonly timestamp: number;
  readonly revision: number;
}

const DEFAULT_LOOKBACK_MS = 300;
const DEFAULT_MAX_HISTORY_ENTRIES = 128;
const DEFAULT_MAX_HISTORY_AGE_MS = 5000;
const DEFAULT_DRAG_THRESHOLD_PX = 12;
const DEFAULT_REVIEW_TTL_MS = 30_000;

export function createDecisionEngine(options: EngineOptions): DecisionEngine {
  const now = options.now;
  const lookbackMs = options.lookbackMs ?? DEFAULT_LOOKBACK_MS;
  const maxHistoryEntries = options.maxHistoryEntries ?? DEFAULT_MAX_HISTORY_ENTRIES;
  const maxHistoryAgeMs = options.maxHistoryAgeMs ?? DEFAULT_MAX_HISTORY_AGE_MS;
  const dragThresholdPx = options.dragThresholdPx ?? DEFAULT_DRAG_THRESHOLD_PX;
  const reviewTtlMs = options.reviewTtlMs ?? DEFAULT_REVIEW_TTL_MS;

  const history = new RegionHistory({
    maxEntries: maxHistoryEntries,
    maxAgeMs: maxHistoryAgeMs,
    lookbackMs
  });

  const controls = new Map<string, ControlDescriptor>();
  const activePointers = new Map<number, ActivePointer>();
  const listeners = new Set<EngineListener>();
  const consumedTokens = new Set<string>();

  let state: GuardState = 'idle';
  let revision = 0;
  let tokenCounter = 0;
  let pendingReview: PendingReview | null = null;
  let lastFocus: FocusRecord | null = null;
  let destroyed = false;

  const emit = (event: EngineEvent): void => {
    for (const listener of listeners) {
      listener(event);
    }
  };

  const getTimestamp = (explicit?: number): number => {
    return explicit !== undefined ? explicit : now();
  };

  const nextToken = (): string => {
    tokenCounter += 1;
    return `il-rev-${revision}-${tokenCounter}`;
  };

  const pushUnique = (arr: string[], value: string | null): void => {
    if (value !== null && !arr.includes(value)) {
      arr.push(value);
    }
  };

  const recordMidPressEvidence = (slotId: string, actionId: string): void => {
    const control = controls.get(slotId);
    for (const pointer of activePointers.values()) {
      if (pointer.cancelled) {
        continue;
      }
      const matchesSlot = pointer.slotId === slotId;
      const matchesPoint = control ? pointInRect(pointer.startPoint, control.rect) : false;
      if (matchesSlot || matchesPoint) {
        pushUnique(pointer.midPressActionIds, actionId);
      }
    }
  };

  const buildReviewOptions = (
    slotId: string | null,
    previousActionId: string | null,
    pressedActionId: string | null,
    currentActionId: string | null
  ): ReviewOption[] => {
    const out: ReviewOption[] = [];
    const seen = new Set<string>();

    const tryAdd = (actionId: string | null, role: ReviewOption['role']): void => {
      if (!actionId || seen.has(actionId)) {
        return;
      }
      // Only expose currently valid, enabled controls.
      for (const ctrl of controls.values()) {
        if (ctrl.actionId === actionId && ctrl.enabled) {
          seen.add(actionId);
          out.push({
            slotId: ctrl.slotId,
            actionId: ctrl.actionId,
            enabled: true,
            role
          });
          return;
        }
      }
    };

    tryAdd(previousActionId, 'previous');
    tryAdd(pressedActionId, 'pressed');
    tryAdd(currentActionId, 'current');

    // If slotId has a valid current control not yet included, add it.
    if (slotId) {
      const slotCtrl = controls.get(slotId);
      if (slotCtrl && slotCtrl.enabled && !seen.has(slotCtrl.actionId)) {
        seen.add(slotCtrl.actionId);
        out.push({
          slotId: slotCtrl.slotId,
          actionId: slotCtrl.actionId,
          enabled: true,
          role: 'current'
        });
      }
    }

    return out;
  };

  const upsertControl = (
    control: ControlDescriptor,
    timestamp: number,
    eventType: 'register' | 'update',
    bumpRevision: boolean
  ): boolean => {
    const prev = controls.get(control.slotId);
    const identityChanged =
      !prev ||
      prev.actionId !== control.actionId ||
      prev.enabled !== control.enabled;
    const geometryChanged = !prev || !rectsEqual(prev.rect, control.rect);

    if (!identityChanged && !geometryChanged) {
      return false;
    }

    // Only logical identity / availability changes bump revision and invalidate open reviews.
    // Geometry-only shifts still record in history so pointer hit-testing remains accurate.
    if (bumpRevision && identityChanged) {
      revision += 1;
    }

    const normalized: ControlDescriptor = {
      slotId: control.slotId,
      actionId: control.actionId,
      enabled: control.enabled,
      rect: { ...control.rect }
    };
    controls.set(normalized.slotId, normalized);

    history.record({
      timestamp,
      revision,
      slotId: normalized.slotId,
      actionId: normalized.actionId,
      enabled: normalized.enabled,
      rect: normalized.rect
    });

    recordMidPressEvidence(normalized.slotId, normalized.actionId);

    emit({
      type: eventType,
      timestamp,
      state,
      revision,
      detail: `${normalized.slotId}:${normalized.actionId}`
    });

    return true;
  };

  const register = (control: ControlDescriptor, explicitTimestamp?: number): number => {
    if (destroyed) return revision;
    const timestamp = getTimestamp(explicitTimestamp);
    upsertControl(control, timestamp, 'register', true);
    return revision;
  };

  const update = (control: ControlDescriptor, explicitTimestamp?: number): number => {
    if (destroyed) return revision;
    const timestamp = getTimestamp(explicitTimestamp);
    upsertControl(control, timestamp, 'update', true);
    return revision;
  };

  const updateBatch = (
    batch: readonly ControlDescriptor[],
    explicitTimestamp?: number
  ): number => {
    if (destroyed || batch.length === 0) return revision;
    const timestamp = getTimestamp(explicitTimestamp);
    let anyIdentityChanged = false;
    for (const control of batch) {
      const prev = controls.get(control.slotId);
      if (
        !prev ||
        prev.actionId !== control.actionId ||
        prev.enabled !== control.enabled
      ) {
        anyIdentityChanged = true;
        break;
      }
    }
    if (anyIdentityChanged) {
      revision += 1;
    }
    for (const control of batch) {
      upsertControl(control, timestamp, 'update', false);
    }
    return revision;
  };

  const remove = (slotId: string, explicitTimestamp?: number): number => {
    if (destroyed) return revision;
    const timestamp = getTimestamp(explicitTimestamp);
    if (!controls.has(slotId)) {
      return revision;
    }
    revision += 1;
    controls.delete(slotId);
    history.recordRemoval(slotId, timestamp);
    emit({
      type: 'remove',
      timestamp,
      state,
      revision,
      detail: slotId
    });
    return revision;
  };

  const recordFocus = (input: FocusInput): void => {
    if (destroyed) return;
    const timestamp = getTimestamp(input.timestamp);
    const control = controls.get(input.slotId);
    if (!control) {
      lastFocus = null;
      return;
    }
    lastFocus = {
      slotId: control.slotId,
      actionId: control.actionId,
      timestamp,
      revision
    };
    emit({
      type: 'focus',
      timestamp,
      state,
      revision,
      detail: `${control.slotId}:${control.actionId}`
    });
  };

  const recordScroll = (explicitTimestamp?: number): void => {
    if (destroyed) return;
    const timestamp = getTimestamp(explicitTimestamp);
    for (const pointer of activePointers.values()) {
      pointer.scrolled = true;
    }
    emit({ type: 'scroll', timestamp, state, revision });
  };

  const invalidateViewport = (explicitTimestamp?: number): void => {
    if (destroyed) return;
    const timestamp = getTimestamp(explicitTimestamp);
    for (const pointer of activePointers.values()) {
      pointer.invalidated = true;
    }
    emit({ type: 'invalidate', timestamp, state, revision });
  };

  const handlePointerDown = (input: PointerDownInput): void => {
    if (destroyed) return;
    const timestamp = getTimestamp(input.timestamp);
    const control = controls.get(input.slotId);
    const windowStart = timestamp - lookbackMs;
    const query = history.queryPointOccupants(input.point, windowStart, timestamp);

    const pointer: ActivePointer = {
      pointerId: input.pointerId,
      slotId: input.slotId,
      startPoint: { x: input.point.x, y: input.point.y },
      pressedAt: timestamp,
      pressedRevision: revision,
      pressedActionId: control ? control.actionId : null,
      pressedEnabled: control ? control.enabled : false,
      lookbackActionIds: [...query.actionIds],
      hadHistoryAtPoint: query.sawAnySnapshotAtPoint,
      historyOverflowed: query.overflowed,
      midPressActionIds: control ? [control.actionId] : [],
      pointerType: input.pointerType ?? 'unknown',
      dragged: false,
      scrolled: false,
      invalidated: false,
      cancelled: false
    };

    activePointers.set(input.pointerId, pointer);
    if (state !== 'awaiting_review') {
      state = 'pressed';
    }

    emit({
      type: 'pointerdown',
      timestamp,
      state,
      revision,
      detail: `${input.pointerId}:${input.slotId}:${pointer.pressedActionId ?? 'none'}`
    });
  };

  const handlePointerMove = (input: PointerMoveInput): void => {
    if (destroyed) return;
    const pointer = activePointers.get(input.pointerId);
    if (!pointer) return;
    const dx = input.point.x - pointer.startPoint.x;
    const dy = input.point.y - pointer.startPoint.y;
    if (Math.hypot(dx, dy) > dragThresholdPx) {
      pointer.dragged = true;
    }
  };

  const handlePointerCancel = (pointerId: number, explicitTimestamp?: number): void => {
    if (destroyed) return;
    const timestamp = getTimestamp(explicitTimestamp);
    const pointer = activePointers.get(pointerId);
    if (!pointer) return;
    pointer.cancelled = true;
    activePointers.delete(pointerId);
    if (activePointers.size === 0 && state === 'pressed') {
      state = 'cancelled';
    }
    emit({
      type: 'pointercancel',
      timestamp,
      state,
      revision,
      detail: String(pointerId)
    });
  };

  const makeCancelDecision = (
    timestamp: number,
    reasons: ReasonCode[],
    slotId: string | null,
    actionId: string | null,
    previousActionId: string | null,
    historyInsufficient: boolean
  ): Decision => {
    if (state !== 'awaiting_review') {
      state = 'cancelled';
    }
    const decision: Decision = {
      kind: 'cancel',
      state,
      reasons,
      timestamp,
      revision,
      slotId,
      actionId,
      previousActionId,
      pendingReview: state === 'awaiting_review' ? pendingReview : null,
      historyInsufficient
    };
    emit({
      type: 'decision',
      timestamp,
      state,
      revision,
      detail: `cancel:${reasons.join(',')}`
    });
    return decision;
  };

  const makeReviewDecision = (params: {
    timestamp: number;
    reasons: ReasonCode[];
    slotId: string | null;
    previousActionId: string | null;
    pressedActionId: string | null;
    currentActionId: string | null;
    observedActionIds: string[];
    trigger: PendingReview['trigger'];
    historyInsufficient: boolean;
  }): Decision => {
    const token = nextToken();
    const review: PendingReview = {
      token,
      revision,
      createdAt: params.timestamp,
      expiresAt: params.timestamp + reviewTtlMs,
      slotId: params.slotId,
      previousActionId: params.previousActionId,
      pressedActionId: params.pressedActionId,
      currentActionId: params.currentActionId,
      observedActionIds: [...params.observedActionIds],
      reasons: [...params.reasons],
      options: buildReviewOptions(
        params.slotId,
        params.previousActionId,
        params.pressedActionId,
        params.currentActionId
      ),
      trigger: params.trigger
    };

    pendingReview = review;
    state = 'awaiting_review';

    const decision: Decision = {
      kind: 'review',
      state,
      reasons: review.reasons,
      timestamp: params.timestamp,
      revision,
      slotId: params.slotId,
      actionId: params.currentActionId,
      previousActionId: params.previousActionId,
      pendingReview: review,
      historyInsufficient: params.historyInsufficient
    };

    emit({
      type: 'decision',
      timestamp: params.timestamp,
      state,
      revision,
      detail: `review:${review.reasons.join(',')}`
    });

    return decision;
  };

  const makeAllowDecision = (
    timestamp: number,
    slotId: string,
    actionId: string,
    reason: ReasonCode
  ): Decision => {
    state = 'committed';
    const decision: Decision = {
      kind: 'allow',
      state,
      reasons: [reason],
      timestamp,
      revision,
      slotId,
      actionId,
      previousActionId: null,
      pendingReview: null,
      historyInsufficient: false
    };
    emit({
      type: 'decision',
      timestamp,
      state,
      revision,
      detail: `allow:${reason}:${actionId}`
    });
    return decision;
  };

  const requestPointerActivation = (input: PointerUpInput): Decision => {
    const timestamp = getTimestamp(input.timestamp);
    if (destroyed) {
      return makeCancelDecision(timestamp, ['ENGINE_DESTROYED'], input.slotId ?? null, null, null, false);
    }

    const pointer = activePointers.get(input.pointerId);
    activePointers.delete(input.pointerId);

    if (state === 'awaiting_review' && pendingReview) {
      return makeCancelDecision(
        timestamp,
        ['PENDING_REVIEW_ACTIVE'],
        input.slotId ?? null,
        null,
        pendingReview.previousActionId,
        false
      );
    }

    if (!pointer) {
      return makeCancelDecision(
        timestamp,
        ['UNKNOWN_POINTER'],
        input.slotId ?? null,
        null,
        null,
        false
      );
    }

    if (pointer.cancelled) {
      return makeCancelDecision(
        timestamp,
        ['POINTER_CANCELLED'],
        pointer.slotId,
        pointer.pressedActionId,
        null,
        pointer.historyOverflowed
      );
    }

    if (pointer.dragged) {
      return makeCancelDecision(
        timestamp,
        ['POINTER_DRAGGED'],
        pointer.slotId,
        pointer.pressedActionId,
        null,
        pointer.historyOverflowed
      );
    }

    if (pointer.scrolled) {
      return makeCancelDecision(
        timestamp,
        ['VIEWPORT_SCROLLED'],
        pointer.slotId,
        pointer.pressedActionId,
        null,
        pointer.historyOverflowed
      );
    }

    if (pointer.invalidated) {
      return makeCancelDecision(
        timestamp,
        ['VIEWPORT_INVALIDATED'],
        pointer.slotId,
        pointer.pressedActionId,
        null,
        pointer.historyOverflowed
      );
    }

    const currentSlotId = input.slotId ?? pointer.slotId;
    const current = controls.get(currentSlotId);

    if (!current) {
      return makeCancelDecision(
        timestamp,
        ['TARGET_REMOVED'],
        currentSlotId,
        null,
        pointer.pressedActionId,
        pointer.historyOverflowed
      );
    }

    if (!current.enabled) {
      return makeCancelDecision(
        timestamp,
        ['TARGET_DISABLED'],
        currentSlotId,
        current.actionId,
        pointer.pressedActionId,
        pointer.historyOverflowed
      );
    }

    // Gather all distinct action IDs observed at this point/slot across lookback + press + activation.
    const observed: string[] = [];
    for (const id of pointer.lookbackActionIds) pushUnique(observed, id);
    pushUnique(observed, pointer.pressedActionId);
    for (const id of pointer.midPressActionIds) pushUnique(observed, id);
    pushUnique(observed, current.actionId);

    const reasons: ReasonCode[] = [];

    if (pointer.historyOverflowed) {
      reasons.push('HISTORY_OVERFLOW');
    }

    // Distinguish a target with no earlier occupant from a known replacement.
    if (
      pointer.pressedActionId === null &&
      !pointer.hadHistoryAtPoint &&
      pointer.lookbackActionIds.length === 0
    ) {
      reasons.push('NEW_TARGET_NO_HISTORY');
    }

    const lookbackChanged = pointer.lookbackActionIds.some(
      (id) => id !== current.actionId
    );
    const pressedDiffersFromCurrent =
      pointer.pressedActionId !== null && pointer.pressedActionId !== current.actionId;
    const midPressChanged = pointer.midPressActionIds.some(
      (id) => id !== current.actionId
    );

    if (pressedDiffersFromCurrent) {
      reasons.push('MID_PRESS_SUBSTITUTION');
    } else if (midPressChanged) {
      reasons.push('SLOT_CHANGED_BACK');
    } else if (lookbackChanged) {
      // Check if it returned to the earliest baseline action within the lookback.
      const distinctLookback = new Set(pointer.lookbackActionIds);
      if (distinctLookback.size > 1 && pointer.lookbackActionIds[0] === current.actionId) {
        reasons.push('SLOT_CHANGED_BACK');
      } else {
        reasons.push('RECENT_SUBSTITUTION');
      }
    }

    const previousActionId =
      observed.find((id) => id !== current.actionId) ??
      (observed.length > 1 ? observed[0] ?? null : null);

    if (reasons.length > 0) {
      return makeReviewDecision({
        timestamp,
        reasons,
        slotId: currentSlotId,
        previousActionId,
        pressedActionId: pointer.pressedActionId,
        currentActionId: current.actionId,
        observedActionIds: observed,
        trigger: 'pointer',
        historyInsufficient: pointer.historyOverflowed
      });
    }

    return makeAllowDecision(timestamp, currentSlotId, current.actionId, 'STABLE_TARGET');
  };

  const requestKeyboardActivation = (input: KeyboardActivationInput): Decision => {
    const timestamp = getTimestamp(input.timestamp);
    if (destroyed) {
      return makeCancelDecision(timestamp, ['ENGINE_DESTROYED'], input.slotId, null, null, false);
    }

    if (state === 'awaiting_review' && pendingReview) {
      return makeCancelDecision(
        timestamp,
        ['PENDING_REVIEW_ACTIVE'],
        input.slotId,
        null,
        pendingReview.previousActionId,
        false
      );
    }

    const current = controls.get(input.slotId);
    if (!current) {
      return makeCancelDecision(timestamp, ['TARGET_REMOVED'], input.slotId, null, null, false);
    }
    if (!current.enabled) {
      return makeCancelDecision(
        timestamp,
        ['TARGET_DISABLED'],
        input.slotId,
        current.actionId,
        lastFocus?.slotId === input.slotId ? lastFocus.actionId : null,
        false
      );
    }

    // Compare focused action with current action if focus history exists for this slot.
    if (lastFocus && lastFocus.slotId === input.slotId && lastFocus.actionId !== current.actionId) {
      return makeReviewDecision({
        timestamp,
        reasons: ['FOCUS_TARGET_CHANGED'],
        slotId: input.slotId,
        previousActionId: lastFocus.actionId,
        pressedActionId: lastFocus.actionId,
        currentActionId: current.actionId,
        observedActionIds: [lastFocus.actionId, current.actionId],
        trigger: 'keyboard',
        historyInsufficient: false
      });
    }

    return makeAllowDecision(timestamp, input.slotId, current.actionId, 'STABLE_KEYBOARD_TARGET');
  };

  const requestProgrammaticActivation = (input: ProgrammaticActivationInput): Decision => {
    const timestamp = getTimestamp(input.timestamp);
    if (destroyed) {
      return makeCancelDecision(timestamp, ['ENGINE_DESTROYED'], input.slotId, null, null, false);
    }

    if (state === 'awaiting_review' && pendingReview) {
      return makeCancelDecision(
        timestamp,
        ['PENDING_REVIEW_ACTIVE'],
        input.slotId,
        null,
        pendingReview.previousActionId,
        false
      );
    }

    const current = controls.get(input.slotId);
    if (!current) {
      return makeCancelDecision(
        timestamp,
        ['TARGET_UNREGISTERED'],
        input.slotId,
        null,
        null,
        false
      );
    }
    if (!current.enabled) {
      return makeCancelDecision(
        timestamp,
        ['TARGET_DISABLED'],
        input.slotId,
        current.actionId,
        null,
        false
      );
    }

    return makeAllowDecision(timestamp, input.slotId, current.actionId, 'STABLE_TARGET');
  };

  const resolve = (
    token: string,
    choice: { readonly type: 'confirm'; readonly actionId: string } | { readonly type: 'cancel' },
    explicitTimestamp?: number
  ): ResolutionResult => {
    const timestamp = getTimestamp(explicitTimestamp);

    if (destroyed) {
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: null,
        reasons: ['ENGINE_DESTROYED'],
        timestamp,
        revision
      };
    }

    if (consumedTokens.has(token)) {
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: null,
        reasons: ['REVIEW_ALREADY_CONSUMED'],
        timestamp,
        revision
      };
    }

    if (!pendingReview || pendingReview.token !== token) {
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: null,
        reasons: ['STALE_REVIEW_TOKEN'],
        timestamp,
        revision
      };
    }

    const review = pendingReview;
    consumedTokens.add(token);
    pendingReview = null;

    if (choice.type === 'cancel') {
      state = 'cancelled';
      emit({
        type: 'resolve',
        timestamp,
        state,
        revision,
        detail: `cancel:${token}`
      });
      return {
        status: 'cancelled',
        state,
        actionId: null,
        slotId: review.slotId,
        reasons: ['USER_CANCELLED'],
        timestamp,
        revision
      };
    }

    if (timestamp > review.expiresAt) {
      state = 'cancelled';
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: review.slotId,
        reasons: ['REVIEW_EXPIRED'],
        timestamp,
        revision
      };
    }

    if (revision !== review.revision) {
      state = 'cancelled';
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: review.slotId,
        reasons: ['REVIEW_REVISION_CHANGED'],
        timestamp,
        revision
      };
    }

    const option = review.options.find((opt) => opt.actionId === choice.actionId);
    if (!option) {
      state = 'cancelled';
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: review.slotId,
        reasons: ['REVIEW_CHOICE_INVALID'],
        timestamp,
        revision
      };
    }

    const liveControl = controls.get(option.slotId);
    if (!liveControl || !liveControl.enabled || liveControl.actionId !== option.actionId) {
      state = 'cancelled';
      return {
        status: 'rejected',
        state,
        actionId: null,
        slotId: option.slotId,
        reasons: ['REVIEW_CHOICE_INVALID'],
        timestamp,
        revision
      };
    }

    state = 'committed';
    emit({
      type: 'resolve',
      timestamp,
      state,
      revision,
      detail: `confirm:${token}:${liveControl.actionId}`
    });

    return {
      status: 'committed',
      state,
      actionId: liveControl.actionId,
      slotId: liveControl.slotId,
      reasons: ['STABLE_TARGET'],
      timestamp,
      revision
    };
  };

  const subscribe = (listener: EngineListener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const destroy = (explicitTimestamp?: number): void => {
    if (destroyed) return;
    const timestamp = getTimestamp(explicitTimestamp);
    destroyed = true;
    pendingReview = null;
    activePointers.clear();
    controls.clear();
    history.clear();
    lastFocus = null;
    state = 'cancelled';
    emit({
      type: 'destroy',
      timestamp,
      state,
      revision
    });
    listeners.clear();
  };

  return {
    getState: () => state,
    getRevision: () => revision,
    getPendingReview: () => pendingReview,
    getControls: () => Array.from(controls.values()),
    getHistorySize: () => history.size,
    isHistoryInsufficient: () => history.hasOverflowed,
    register,
    update,
    updateBatch,
    remove,
    recordFocus,
    recordScroll,
    invalidateViewport,
    handlePointerDown,
    handlePointerMove,
    handlePointerCancel,
    requestPointerActivation,
    requestKeyboardActivation,
    requestProgrammaticActivation,
    resolve,
    subscribe,
    destroy
  };
}
