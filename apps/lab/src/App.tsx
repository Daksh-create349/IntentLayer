import { useCallback, useEffect, useRef, useState } from 'react';
import { useIntentGuard, type GuardEventEntry } from '@intentlayer/react';
import { ReviewDialog } from './ReviewDialog.js';
import {
  SCENARIOS,
  findItemLabel,
  type ScenarioId,
  type ScenarioItem
} from './scenarios.js';

interface CommitEntry {
  readonly id: number;
  readonly actionId: string;
  readonly label: string;
  readonly slotId: string;
  readonly source: 'direct' | 'review' | 'unprotected';
  readonly elapsedMs: number;
}

interface TimelineEntry {
  readonly id: number;
  readonly elapsedMs: number;
  readonly kind: string;
  readonly message: string;
  readonly tone: 'neutral' | 'accent' | 'warning' | 'commit';
}

const FIXED_SLOTS = ['slot-1', 'slot-2'] as const;

export function App() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('contacts');
  return (
    <LabExperiment
      key={scenarioId}
      scenarioId={scenarioId}
      onSwitchScenario={setScenarioId}
    />
  );
}

function LabExperiment({
  scenarioId,
  onSwitchScenario
}: {
  scenarioId: ScenarioId;
  onSwitchScenario: (id: ScenarioId) => void;
}) {
  const scenario = SCENARIOS[scenarioId];

  const [items, setItems] = useState<readonly [ScenarioItem, ScenarioItem]>(
    scenario.initialItems
  );
  const [protectionOn, setProtectionOn] = useState(true);
  const [freezeOrder, setFreezeOrder] = useState(false);
  const [refreshDelayMs, setRefreshDelayMs] = useState(225);
  const [lookbackMs, setLookbackMs] = useState(300);
  const [experimentRunning, setExperimentRunning] = useState(false);
  const [swapCompleted, setSwapCompleted] = useState(false);
  const [commits, setCommits] = useState<CommitEntry[]>([]);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [statusMessage, setStatusMessage] = useState('Ready. Local simulation active.');
  const [unrelatedCount, setUnrelatedCount] = useState(0);

  const experimentStartRef = useRef<number>(performance.now());
  const refreshTimerRef = useRef<number | null>(null);
  const demoTapTimerRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const commitCountRef = useRef(0);
  const slot1Ref = useRef<HTMLButtonElement | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;

  const appendTimeline = useCallback(
    (kind: string, message: string, tone: TimelineEntry['tone'] = 'neutral') => {
      seqRef.current += 1;
      const elapsedMs = Math.max(0, Math.round(performance.now() - experimentStartRef.current));
      setTimeline((prev) => {
        const next: TimelineEntry[] = [
          ...prev,
          { id: seqRef.current, elapsedMs, kind, message, tone }
        ];
        return next.length > 80 ? next.slice(next.length - 80) : next;
      });
    },
    []
  );

  const handleCommit = useCallback(
    (
      actionId: string,
      ctx: { slotId: string; source: 'direct' | 'review' | 'unprotected'; timestamp: number }
    ) => {
      const activeScenario = scenarioRef.current;
      const label = findItemLabel(activeScenario, actionId, itemsRef.current);
      const elapsedMs = Math.max(0, Math.round(performance.now() - experimentStartRef.current));
      seqRef.current += 1;
      const id = seqRef.current;

      commitCountRef.current += 1;
      const totalCommits = commitCountRef.current;

      setCommits((prev) => [
        ...prev,
        { id, actionId, label, slotId: ctx.slotId, source: ctx.source, elapsedMs }
      ]);

      const verb = activeScenario.commitVerb(label);
      setStatusMessage(`${verb} (${ctx.source}). Total simulated operations: ${totalCommits}.`);
      appendTimeline('commit', `${verb} via ${ctx.source}`, 'commit');
    },
    [appendTimeline]
  );

  const handleGuardEvent = useCallback(
    (event: GuardEventEntry) => {
      if (event.kind === 'register') return;
      if (event.kind === 'decision') {
        const reasons = event.reasons?.join(', ') ?? '';
        if (event.detail === 'review') {
          setStatusMessage('Review required before committing. Choose a valid action or cancel.');
          appendTimeline(
            'review',
            `Guard paused activation (${reasons || 'conflict detected'})`,
            'warning'
          );
        } else if (event.detail === 'cancel') {
          appendTimeline(
            'cancel',
            `Activation cancelled (${reasons || 'invalidated'})`,
            'warning'
          );
        } else if (event.detail === 'allow') {
          appendTimeline('allow', `Stable target allowed (${reasons})`, 'accent');
        }
      } else if (event.kind === 'resolve') {
        if (event.detail === 'cancelled') {
          setStatusMessage('Review cancelled. Zero simulated operations recorded by this action.');
          appendTimeline('cancelled', 'User cancelled review — nothing committed', 'warning');
        } else if (event.detail === 'rejected') {
          setStatusMessage('Review choice rejected because the state changed or expired.');
          appendTimeline(
            'rejected',
            `Resolution rejected (${event.reasons?.join(', ') ?? 'stale'})`,
            'warning'
          );
        }
      } else if (event.kind === 'pointerdown') {
        appendTimeline('pointerdown', `Pressed ${event.slotId ?? ''}`, 'neutral');
      }
    },
    [appendTimeline]
  );

  const guard = useIntentGuard({
    lookbackMs,
    enabled: protectionOn,
    onCommit: handleCommit,
    onEvent: handleGuardEvent
  });

  const { syncSlots } = guard;
  // Synchronize logical identities whenever items change.
  useEffect(() => {
    syncSlots(
      items.map((item, index) => ({
        slotId: FIXED_SLOTS[index] ?? `slot-${index + 1}`,
        actionId: item.actionId,
        enabled: true
      }))
    );
  }, [items, syncSlots]);

  const clearTimers = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
    if (demoTapTimerRef.current !== null) {
      window.clearTimeout(demoTapTimerRef.current);
      demoTapTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const performSwap = useCallback(() => {
    const prev = itemsRef.current;
    const swapped: readonly [ScenarioItem, ScenarioItem] = [prev[1], prev[0]];
    itemsRef.current = swapped;
    // Synchronously notify the guard of the updated slot identities before paint.
    guard.syncSlots([
      { slotId: FIXED_SLOTS[0], actionId: swapped[0].actionId, enabled: true },
      { slotId: FIXED_SLOTS[1], actionId: swapped[1].actionId, enabled: true }
    ]);
    setItems(swapped);
    setSwapCompleted(true);
    appendTimeline(
      'refresh',
      'Rows swapped at fixed coordinates (same DOM nodes and geometry)',
      'warning'
    );
  }, [appendTimeline, guard]);

  const resetExperiment = useCallback(
    (targetScenarioId: ScenarioId = scenarioId) => {
      clearTimers();
      if (guard.snapshot.pendingReview) {
        guard.cancelReview();
      }
      const nextScenario = SCENARIOS[targetScenarioId];
      experimentStartRef.current = performance.now();
      commitCountRef.current = 0;
      itemsRef.current = nextScenario.initialItems;
      setItems(nextScenario.initialItems);
      setExperimentRunning(false);
      setSwapCompleted(false);
      setCommits([]);
      setTimeline([]);
      setStatusMessage(`Reset ${nextScenario.tabLabel.toLowerCase()} scenario. Ready.`);
      guard.syncSlots([
        { slotId: FIXED_SLOTS[0], actionId: nextScenario.initialItems[0].actionId, enabled: true },
        { slotId: FIXED_SLOTS[1], actionId: nextScenario.initialItems[1].actionId, enabled: true }
      ]);
    },
    [clearTimers, guard, scenarioId]
  );

  const switchScenario = (nextId: ScenarioId) => {
    if (nextId === scenarioId) return;
    clearTimers();
    onSwitchScenario(nextId);
  };

  const startManualTrial = () => {
    if (experimentRunning) return;
    clearTimers();
    experimentStartRef.current = performance.now();
    setSwapCompleted(false);
    setExperimentRunning(true);
    appendTimeline(
      'start',
      freezeOrder
        ? 'Manual trial started (order frozen — rows will not swap)'
        : `Manual trial started (refresh scheduled in ${refreshDelayMs} ms)`,
      'accent'
    );
    setStatusMessage(
      freezeOrder
        ? 'Order frozen. Tap a row when ready.'
        : `Trial started. Tap the first row around ${refreshDelayMs} ms.`
    );

    if (!freezeOrder) {
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        performSwap();
        setExperimentRunning(false);
      }, refreshDelayMs);
    } else {
      setExperimentRunning(false);
    }
  };

  const runDemonstration = () => {
    if (experimentRunning) return;
    resetExperiment(scenarioId);
    experimentStartRef.current = performance.now();
    setExperimentRunning(true);
    appendTimeline(
      'demo',
      freezeOrder
        ? 'Demonstration started with frozen order'
        : `Demonstration started: swap at ${refreshDelayMs} ms, simulated tap at ${refreshDelayMs + 25} ms`,
      'accent'
    );

    const tapDelay = refreshDelayMs + 25;

    if (!freezeOrder) {
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        performSwap();
      }, refreshDelayMs);
    }

    demoTapTimerRef.current = window.setTimeout(() => {
      demoTapTimerRef.current = null;
      const firstButton =
        slot1Ref.current ??
        document.querySelector<HTMLButtonElement>('[data-slot-id="slot-1"]');
      if (firstButton) {
        const rect = firstButton.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const PointerCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
        firstButton.dispatchEvent(
          new PointerCtor('pointerdown', {
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            button: 0,
            ...(typeof PointerEvent !== 'undefined' ? { pointerId: 42, pointerType: 'touch' } : {})
          })
        );
        window.setTimeout(() => {
          firstButton.dispatchEvent(
            new PointerCtor('pointerup', {
              bubbles: true,
              cancelable: true,
              clientX: cx,
              clientY: cy,
              button: 0,
              ...(typeof PointerEvent !== 'undefined' ? { pointerId: 42, pointerType: 'touch' } : {})
            })
          );
          setExperimentRunning(false);
        }, 12);
      } else {
        setExperimentRunning(false);
      }
    }, tapDelay);
  };

  const pendingReview = guard.snapshot.pendingReview;

  return (
    <div className="lab-shell">
      <header className="lab-header">
        <div className="header-brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <h1 className="lab-title">IntentLayer Lab</h1>
            <p className="lab-subtitle">
              Reproduce late-refresh target swaps and test pre-commit protection.
            </p>
          </div>
        </div>
        <div className="scenario-tabs" role="tablist" aria-label="Demo scenario">
          {(['contacts', 'files'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={scenarioId === id}
              className={`tab-btn ${scenarioId === id ? 'is-active' : ''}`}
              onClick={() => switchScenario(id)}
              disabled={experimentRunning}
            >
              {SCENARIOS[id].tabLabel}
            </button>
          ))}
        </div>
      </header>

      <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="status-region">
        {statusMessage}
      </div>

      <main className="lab-grid">
        <section className="picker-column" aria-label="Interactive picker">
          <div className="controls-bar">
            <div className="control-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={startManualTrial}
                disabled={experimentRunning}
                data-testid="btn-start"
              >
                Try manually
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={runDemonstration}
                disabled={experimentRunning}
                data-testid="btn-demo"
              >
                Run demonstration
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => resetExperiment(scenarioId)}
                data-testid="btn-reset"
              >
                Reset
              </button>
            </div>

            <div className="control-row toggles-row">
              <label className="toggle-field">
                <input
                  type="checkbox"
                  checked={protectionOn}
                  onChange={(e) => setProtectionOn(e.target.checked)}
                  data-testid="toggle-protection"
                />
                <span>
                  Protection <strong>{protectionOn ? 'On' : 'Off'}</strong>
                </span>
              </label>

              <label className="toggle-field">
                <input
                  type="checkbox"
                  checked={freezeOrder}
                  onChange={(e) => setFreezeOrder(e.target.checked)}
                  data-testid="toggle-freeze"
                />
                <span>Freeze order</span>
              </label>
            </div>

            <div className="control-row sliders-row">
              <label className="number-field">
                <span>Refresh delay (ms)</span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  step={25}
                  value={refreshDelayMs}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 2000) {
                      setRefreshDelayMs(parsed);
                    }
                  }}
                  data-testid="input-refresh-delay"
                />
              </label>

              <details className="advanced-control">
                <summary>Advanced</summary>
                <label className="number-field">
                  <span>Lookback window (ms)</span>
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    step={50}
                    value={lookbackMs}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 2000) {
                        setLookbackMs(parsed);
                      }
                    }}
                    data-testid="input-lookback"
                  />
                </label>
              </details>
            </div>
          </div>

          <div className="phone-frame" ref={guard.rootRef}>
            <div className="phone-header">
              <span className="phone-title">{scenario.regionTitle}</span>
              <span
                className={`mode-pill ${protectionOn ? 'is-on' : 'is-off'}`}
                data-testid="mode-indicator"
              >
                {protectionOn ? 'Guarded' : 'Unprotected'}
              </span>
            </div>

            <div className="slot-list" data-swap-completed={swapCompleted ? 'true' : 'false'}>
              {items.map((item, index) => {
                const slotId = FIXED_SLOTS[index] ?? `slot-${index + 1}`;
                return (
                  <button
                    key={slotId}
                    type="button"
                    className="slot-row"
                    data-slot-id={slotId}
                    data-action-id={item.actionId}
                    data-testid={`slot-${index + 1}`}
                    ref={guard.registerSlot(slotId, item.actionId, true)}
                  >
                    <span className="slot-avatar" aria-hidden="true">
                      {item.badge}
                    </span>
                    <span className="slot-copy">
                      <span className="slot-label">{item.label}</span>
                      <span className="slot-meta">{item.meta}</span>
                    </span>
                    <span className="slot-action-hint">{scenario.operationLabel}</span>
                  </button>
                );
              })}
            </div>

            <p className="sim-notice">{scenario.notice}</p>
          </div>

          <div className="unrelated-strip">
            <span>Outside protected region:</span>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => setUnrelatedCount((c) => c + 1)}
              data-testid="btn-unrelated"
            >
              Unrelated counter ({unrelatedCount})
            </button>
          </div>
        </section>

        <section className="timeline-column" aria-label="Observed results and timeline">
          <div className="summary-strip">
            <div className="metric-box">
              <span className="metric-label">Simulated commits</span>
              <span className="metric-value" data-testid="commit-count">
                {commits.length}
              </span>
            </div>
            <div className="metric-box">
              <span className="metric-label">Guard state</span>
              <span className="metric-value metric-state" data-testid="guard-state">
                {guard.snapshot.state}
              </span>
            </div>
            <div className="metric-box">
              <span className="metric-label">Order</span>
              <span className="metric-value metric-state">
                {swapCompleted ? 'Swapped' : 'Initial'}
              </span>
            </div>
          </div>

          <div className="panel-section">
            <h2 className="panel-heading">Append-only simulated operation log</h2>
            {commits.length === 0 ? (
              <p className="empty-state" data-testid="commit-log-empty">
                No simulated operations committed yet.
              </p>
            ) : (
              <ol className="commit-log" data-testid="commit-log">
                {commits.map((entry) => (
                  <li key={entry.id} className="commit-item" data-action-id={entry.actionId}>
                    <span className="mono-time">{entry.elapsedMs} ms</span>
                    <strong>{entry.label}</strong>
                    <span className="commit-source">{entry.source}</span>
                    <span className="commit-id">{entry.actionId}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="panel-section">
            <h2 className="panel-heading">Synchronised event timeline</h2>
            {timeline.length === 0 ? (
              <p className="empty-state">Start a trial or tap a row to observe events.</p>
            ) : (
              <ol className="timeline-list" data-testid="event-timeline">
                {timeline.map((entry) => (
                  <li key={entry.id} className={`timeline-item tone-${entry.tone}`}>
                    <span className="mono-time">{entry.elapsedMs} ms</span>
                    <span className="timeline-kind">{entry.kind}</span>
                    <span className="timeline-msg">{entry.message}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </main>

      {pendingReview && (
        <ReviewDialog
          review={pendingReview}
          scenario={scenario}
          items={items}
          onConfirm={guard.confirm}
          onCancel={guard.cancelReview}
        />
      )}
    </div>
  );
}
