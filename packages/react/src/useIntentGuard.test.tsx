// @vitest-environment jsdom
import { StrictMode, useEffect, useState } from 'react';
import { render, fireEvent, act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useIntentGuard } from './useIntentGuard.js';
import { IntentReviewDialog } from './IntentReviewDialog.js';

afterEach(() => {
  cleanup();
});

function Harness({ onCommit }: { onCommit: (id: string) => void }) {
  const [items, setItems] = useState([
    { slotId: 'slot-1', actionId: 'asha', label: 'Asha' },
    { slotId: 'slot-2', actionId: 'neha', label: 'Neha' }
  ]);
  const guard = useIntentGuard({
    lookbackMs: 300,
    onCommit: (id) => onCommit(id)
  });

  const { syncSlots } = guard;
  useEffect(() => {
    syncSlots(items.map((item) => ({ slotId: item.slotId, actionId: item.actionId })));
  }, [items, syncSlots]);

  return (
    <div ref={guard.rootRef}>
      {items.map((item) => (
        <button
          key={item.slotId}
          type="button"
          ref={guard.registerSlot(item.slotId, item.actionId)}
        >
          {item.label}
        </button>
      ))}
      <button
        type="button"
        onClick={() =>
          setItems([
            { slotId: 'slot-1', actionId: 'neha', label: 'Neha' },
            { slotId: 'slot-2', actionId: 'asha', label: 'Asha' }
          ])
        }
      >
        Swap
      </button>
      {guard.snapshot.pendingReview && (
        <div role="dialog" aria-label="Confirm choice">
          <span>Review pending</span>
          <button type="button" onClick={() => guard.cancelReview()}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

describe('useIntentGuard (@intentlayer/react)', () => {
  it('handles React Strict Mode without double committing stable keyboard activation', () => {
    const commits: string[] = [];
    const { getByRole } = render(
      <StrictMode>
        <Harness onCommit={(id) => commits.push(id)} />
      </StrictMode>
    );

    const ashaButton = getByRole('button', { name: 'Asha' });
    fireEvent.focus(ashaButton);
    fireEvent.click(ashaButton, { detail: 0 });

    expect(commits).toEqual(['asha']);
  });

  it('catches swap after focus on keyboard activation', () => {
    const commits: string[] = [];
    const { getByRole } = render(
      <Harness onCommit={(id) => commits.push(id)} />
    );

    const row1 = getByRole('button', { name: 'Asha' });
    fireEvent.focus(row1);
    act(() => {
      fireEvent.click(getByRole('button', { name: 'Swap' }));
    });
    // Row 1 is now Neha, focus stayed on slot-1
    fireEvent.click(row1, { detail: 0 });

    expect(commits).toEqual([]);
    expect(getByRole('dialog', { name: 'Confirm choice' })).toBeTruthy();
  });

  it('renders IntentReviewDialog with Cancel focused first and Escape cancelling', () => {
    const confirmed: string[] = [];
    let cancelled = false;
    const review = {
      token: 'tok-1',
      revision: 2,
      createdAt: 1000,
      expiresAt: 31000,
      slotId: 'slot-1',
      previousActionId: 'contact-asha',
      pressedActionId: 'contact-neha',
      currentActionId: 'contact-neha',
      observedActionIds: ['contact-asha', 'contact-neha'],
      reasons: ['RECENT_SUBSTITUTION' as const],
      options: [
        { slotId: 'slot-2', actionId: 'contact-asha', enabled: true, role: 'previous' as const },
        { slotId: 'slot-1', actionId: 'contact-neha', enabled: true, role: 'current' as const }
      ],
      trigger: 'pointer' as const
    };

    const labels: Record<string, string> = {
      'contact-asha': 'Asha',
      'contact-neha': 'Neha'
    };

    const { getByRole, rerender } = render(
      <IntentReviewDialog
        review={review}
        getLabel={(id) => labels[id] ?? id}
        onConfirm={(id) => confirmed.push(id)}
        onCancel={() => {
          cancelled = true;
        }}
      />
    );

    const cancelBtn = getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancelBtn);
    expect(getByRole('dialog').textContent).toContain('Asha to Neha');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(cancelled).toBe(true);
    expect(confirmed).toEqual([]);

    rerender(
      <IntentReviewDialog
        review={{ ...review, token: 'tok-2' }}
        getLabel={(id) => labels[id] ?? id}
        onConfirm={(id) => confirmed.push(id)}
        onCancel={() => {
          cancelled = true;
        }}
      />
    );
    fireEvent.click(getByRole('button', { name: 'Asha' }));
    expect(confirmed).toEqual(['contact-asha']);
  });
});
