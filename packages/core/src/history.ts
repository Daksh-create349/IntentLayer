import type { Point, Rect, SlotSnapshot } from './types.js';

export function pointInRect(point: Point, rect: Rect): boolean {
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

export function rectsEqual(a: Rect, b: Rect): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

export interface HistoryQueryResult {
  readonly actionIds: string[];
  readonly baselineActionIds: string[];
  readonly overflowed: boolean;
  readonly sawAnySnapshotAtPoint: boolean;
}

/**
 * Bounded per-region snapshot history storing change points plus the last
 * baseline preceding the lookback window.
 */
export class RegionHistory {
  private readonly maxEntries: number;
  private readonly maxAgeMs: number;
  private readonly lookbackMs: number;
  private entries: SlotSnapshot[] = [];
  private baselines = new Map<string, SlotSnapshot>();
  private overflowed = false;
  private overflowTimestamp: number | null = null;

  constructor(options: { maxEntries: number; maxAgeMs: number; lookbackMs: number }) {
    this.maxEntries = Math.max(2, options.maxEntries);
    this.maxAgeMs = Math.max(options.lookbackMs, options.maxAgeMs);
    this.lookbackMs = options.lookbackMs;
  }

  get size(): number {
    return this.entries.length;
  }

  get hasOverflowed(): boolean {
    return this.overflowed;
  }

  clear(): void {
    this.entries = [];
    this.baselines.clear();
    this.overflowed = false;
    this.overflowTimestamp = null;
  }

  record(snapshot: SlotSnapshot): void {
    // Only skip if identical to the latest snapshot for this slot.
    const latest = this.findLatestForSlot(snapshot.slotId);
    if (
      latest &&
      latest.actionId === snapshot.actionId &&
      latest.enabled === snapshot.enabled &&
      rectsEqual(latest.rect, snapshot.rect)
    ) {
      return;
    }

    this.entries.push(snapshot);
    this.prune(snapshot.timestamp);
  }

  recordRemoval(slotId: string, timestamp: number): void {
    // Keep baseline cleared if pruned later; mark explicit empty tombstone via baseline update only after age.
    this.prune(timestamp);
    // Remove only if aged out; otherwise historical occupant stays queryable for lookback.
    void slotId;
  }

  prune(now: number): void {
    const keepCutoff = now - Math.max(this.lookbackMs, this.maxAgeMs);

    // Promote entries strictly older than keepCutoff into per-slot baselines.
    let dropCount = 0;
    while (dropCount < this.entries.length) {
      const entry = this.entries[dropCount];
      if (!entry || entry.timestamp >= keepCutoff) {
        break;
      }
      this.baselines.set(entry.slotId, entry);
      dropCount += 1;
    }

    if (dropCount > 0) {
      this.entries.splice(0, dropCount);
    }

    // Enforce strict entry count bound.
    if (this.entries.length > this.maxEntries) {
      const excess = this.entries.length - this.maxEntries;
      const evicted = this.entries.splice(0, excess);
      for (const entry of evicted) {
        this.baselines.set(entry.slotId, entry);
      }
      // If we evicted entries inside the lookback window, mark insufficient history explicitly.
      const lastEvicted = evicted[evicted.length - 1];
      if (lastEvicted && now - lastEvicted.timestamp <= this.lookbackMs) {
        this.overflowed = true;
        this.overflowTimestamp = now;
      }
    }
  }

  /**
   * Returns all distinct action IDs that occupied `point` during the inclusive
   * window `[windowStart, windowEnd]`, plus the active baseline occupant at `windowStart`.
   */
  queryPointOccupants(point: Point, windowStart: number, windowEnd: number): HistoryQueryResult {
    const actionIds: string[] = [];
    const seen = new Set<string>();
    const baselineActionIds: string[] = [];
    const baselineSeen = new Set<string>();
    let sawAnySnapshotAtPoint = false;

    const addUnique = (target: string[], set: Set<string>, id: string): void => {
      if (!set.has(id)) {
        set.add(id);
        target.push(id);
      }
    };

    // Determine the latest state per slot strictly before windowStart.
    const priorBySlot = new Map<string, SlotSnapshot>();
    for (const [slotId, snap] of this.baselines.entries()) {
      if (snap.timestamp < windowStart) {
        priorBySlot.set(slotId, snap);
      }
    }

    for (const snap of this.entries) {
      if (snap.timestamp < windowStart) {
        priorBySlot.set(snap.slotId, snap);
      }
    }

    for (const snap of priorBySlot.values()) {
      if (pointInRect(point, snap.rect)) {
        sawAnySnapshotAtPoint = true;
        addUnique(baselineActionIds, baselineSeen, snap.actionId);
        addUnique(actionIds, seen, snap.actionId);
      }
    }

    // Collect every change point inside the inclusive window [windowStart, windowEnd].
    for (const snap of this.entries) {
      if (snap.timestamp < windowStart || snap.timestamp > windowEnd) {
        continue;
      }
      if (pointInRect(point, snap.rect)) {
        sawAnySnapshotAtPoint = true;
        addUnique(actionIds, seen, snap.actionId);
      }
    }

    const overflowInWindow =
      this.overflowed &&
      this.overflowTimestamp !== null &&
      this.overflowTimestamp >= windowStart;

    return {
      actionIds,
      baselineActionIds,
      overflowed: overflowInWindow,
      sawAnySnapshotAtPoint
    };
  }

  private findLatestForSlot(slotId: string): SlotSnapshot | undefined {
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const entry = this.entries[i];
      if (entry && entry.slotId === slotId) {
        return entry;
      }
    }
    return this.baselines.get(slotId);
  }
}
