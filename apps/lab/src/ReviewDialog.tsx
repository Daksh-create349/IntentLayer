import { useEffect, useRef } from 'react';
import type { PendingReview } from '@intentlayer/react';
import { findItemLabel, type ScenarioConfig, type ScenarioItem } from './scenarios.js';

interface ReviewDialogProps {
  readonly review: PendingReview;
  readonly scenario: ScenarioConfig;
  readonly items: readonly ScenarioItem[];
  readonly onConfirm: (actionId: string) => void;
  readonly onCancel: () => void;
}

export function ReviewDialog({
  review,
  scenario,
  items,
  onConfirm,
  onCancel
}: ReviewDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Initial focus must land on Cancel to prevent accidental confirmation.
    cancelButtonRef.current?.focus();

    return () => {
      previousFocusRef.current?.focus();
    };
  }, [review.token]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) {
        return;
      }

      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey) {
        if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const fromLabel = findItemLabel(scenario, review.previousActionId, items);
  const toLabel = findItemLabel(scenario, review.currentActionId, items);

  const isKnownSwap =
    review.previousActionId !== null &&
    review.currentActionId !== null &&
    review.previousActionId !== review.currentActionId;

  const message = isKnownSwap
    ? scenario.reviewDescription(fromLabel, toLabel)
    : 'This row changed or lacked recent history before activation. Choose which valid action to run, or cancel.';

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="il-review-title"
        aria-describedby="il-review-desc"
        data-testid="review-dialog"
      >
        <div className="dialog-badge">Review required before committing</div>
        <h2 id="il-review-title" className="dialog-title">
          {scenario.reviewQuestion}
        </h2>
        <p id="il-review-desc" className="dialog-description">
          {message}
        </p>

        <div className="dialog-reasons" aria-label="Detection reasons">
          {review.reasons.map((reason) => (
            <span key={reason} className="reason-chip">
              {reason}
            </span>
          ))}
        </div>

        <div className="dialog-actions">
          {review.options.map((option) => {
            const label = findItemLabel(scenario, option.actionId, items);
            return (
              <button
                key={option.actionId}
                type="button"
                className="btn btn-choice"
                data-testid={`review-choice-${option.actionId}`}
                onClick={() => onConfirm(option.actionId)}
              >
                {scenario.confirmVerb(label)}
              </button>
            );
          })}
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn btn-cancel"
            data-testid="review-cancel"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
