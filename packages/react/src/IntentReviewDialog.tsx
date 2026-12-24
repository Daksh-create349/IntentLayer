import { useEffect, useRef, type CSSProperties } from 'react';
import type { PendingReview } from '@intentlayer/dom';

export interface IntentReviewDialogProps {
  /** Active review object from `useIntentGuard().snapshot.pendingReview`. */
  readonly review: PendingReview;
  /** Optional function mapping opaque `actionId` to a human-readable label. */
  readonly getLabel?: (actionId: string) => string;
  /** Dialog heading. Default: "Confirm your choice". */
  readonly title?: string;
  /** Optional custom description. Default describes the change between previous and current action. */
  readonly description?: string;
  /** Cancel button label. Default: "Cancel". */
  readonly cancelLabel?: string;
  /** Optional prefix/formatter for each valid choice button. Default: label only. */
  readonly formatChoiceLabel?: (label: string, actionId: string) => string;
  /** Called with the chosen valid `actionId`. Pass `guard.confirm` directly. */
  readonly onConfirm: (actionId: string) => void;
  /** Called on Cancel click or Escape key. Pass `guard.cancelReview` directly. */
  readonly onCancel: () => void;
}

const BACKDROP_STYLE: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(22, 23, 26, 0.52)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
  zIndex: 1000
};

const PANEL_STYLE: CSSProperties = {
  width: '100%',
  maxWidth: 420,
  background: '#ffffff',
  color: '#16171a',
  border: '2px solid #f59e0b',
  borderRadius: 10,
  padding: 20,
  fontFamily: 'inherit',
  lineHeight: 1.5
};

const BADGE_STYLE: CSSProperties = {
  display: 'inline-block',
  fontSize: 12,
  fontWeight: 700,
  color: '#b45309',
  background: '#fef3c7',
  padding: '3px 8px',
  borderRadius: 4,
  marginBottom: 10
};

const TITLE_STYLE: CSSProperties = {
  margin: '0 0 8px',
  fontSize: 18,
  fontWeight: 700
};

const DESC_STYLE: CSSProperties = {
  margin: '0 0 16px',
  fontSize: 15
};

const ACTIONS_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8
};

const CHOICE_STYLE: CSSProperties = {
  appearance: 'none',
  border: '1px solid transparent',
  borderRadius: 6,
  background: '#1d4ed8',
  color: '#ffffff',
  font: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  padding: '10px 14px',
  minHeight: 40,
  cursor: 'pointer'
};

const CANCEL_STYLE: CSSProperties = {
  appearance: 'none',
  border: '1px solid #d5cfc3',
  borderRadius: 6,
  background: '#efeae0',
  color: '#16171a',
  font: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  padding: '10px 14px',
  minHeight: 40,
  cursor: 'pointer'
};

/**
 * Accessible, zero-CSS-setup review dialog for `@intentlayer/react`.
 *
 * - Focuses Cancel first so pressing Enter or Space never picks a choice accidentally.
 * - Supports Escape to cancel.
 * - Traps Tab focus inside the dialog and restores prior focus on close.
 * - Renders only currently valid options from `review.options`.
 */
export function IntentReviewDialog({
  review,
  getLabel = (id) => id,
  title = 'Confirm your choice',
  description,
  cancelLabel = 'Cancel',
  formatChoiceLabel = (label) => label,
  onConfirm,
  onCancel
}: IntentReviewDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      previousFocusRef.current?.focus();
    };
  }, [review.token]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;

      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey) {
        if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !panelRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const fromLabel = review.previousActionId ? getLabel(review.previousActionId) : null;
  const toLabel = review.currentActionId ? getLabel(review.currentActionId) : null;
  const resolvedDescription =
    description ??
    (fromLabel && toLabel && review.previousActionId !== review.currentActionId
      ? `This control changed from ${fromLabel} to ${toLabel} before activation. Choose an action or cancel.`
      : 'This control changed before activation. Choose a valid action or cancel.');

  const titleId = `il-dialog-title-${review.token}`;
  const descId = `il-dialog-desc-${review.token}`;

  return (
    <div style={BACKDROP_STYLE} role="presentation" data-intentlayer-backdrop="">
      <div
        ref={panelRef}
        style={PANEL_STYLE}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-intentlayer-dialog=""
      >
        <div style={BADGE_STYLE}>Review required before committing</div>
        <h2 id={titleId} style={TITLE_STYLE}>
          {title}
        </h2>
        <p id={descId} style={DESC_STYLE}>
          {resolvedDescription}
        </p>
        <div style={ACTIONS_STYLE}>
          {review.options.map((option) => {
            const label = getLabel(option.actionId);
            return (
              <button
                key={option.actionId}
                type="button"
                style={CHOICE_STYLE}
                onClick={() => onConfirm(option.actionId)}
              >
                {formatChoiceLabel(label, option.actionId)}
              </button>
            );
          })}
          <button
            ref={cancelRef}
            type="button"
            style={CANCEL_STYLE}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
