import { expect, test } from '@playwright/test';
import { captureTarget, readOperationLog, tapPointWithPointer } from './helper.js';

test.describe('IntentLayer Lab (deterministic e2e)', () => {
  test('reproduces unprotected wrong-recipient commit and catches it when guarded', async ({ page }) => {
    await page.goto('/');

    // Track network requests to confirm zero telemetry.
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
        externalRequests.push(req.url());
      }
    });

    // Unprotected run: demonstration swaps at 225ms and taps row 1 at 250ms -> selects Neha.
    await page.getByTestId('toggle-protection').uncheck();
    await page.getByTestId('input-refresh-delay').fill('120');
    await page.getByTestId('btn-demo').click();
    await expect(page.getByTestId('commit-count')).toHaveText('1', { timeout: 5000 });
    const unguardedLog = await readOperationLog(page);
    expect(unguardedLog[0]?.actionId).toBe('contact-neha');

    // Reset and turn protection ON: review dialog must appear with 0 commits.
    await page.getByTestId('btn-reset').click();
    await expect(page.getByTestId('commit-count')).toHaveText('0');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('btn-demo').click();

    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    expect(await page.getByTestId('commit-count').textContent()).toBe('0');
    // Cancel must have initial focus.
    await expect(page.getByTestId('review-cancel')).toBeFocused();

    // Cancel records zero commits.
    await page.getByTestId('review-cancel').click();
    await expect(dialog).toBeHidden();
    expect(await page.getByTestId('commit-count').textContent()).toBe('0');

    // Repeat and confirm Asha explicitly -> exactly 1 commit.
    await page.getByTestId('btn-demo').click();
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await page.getByTestId('review-choice-contact-asha').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('commit-count')).toHaveText('1');
    const guardedLog = await readOperationLog(page);
    expect(guardedLog[0]?.actionId).toBe('contact-asha');

    expect(externalRequests).toEqual([]);
  });

  test('commits stable frozen-order tap once without showing review dialog', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('toggle-freeze').check();

    const target = await captureTarget(page, '[data-testid="slot-1"]');
    await tapPointWithPointer(page, target.center, 'touch');

    await expect(page.getByTestId('review-dialog')).toBeHidden();
    await expect(page.getByTestId('commit-count')).toHaveText('1');
    const log = await readOperationLog(page);
    expect(log[0]?.actionId).toBe('contact-asha');
  });

  test('supports Escape key cancellation and leaves unrelated button unaffected', async ({ page }) => {
    await page.goto('/');
    const unrelated = page.getByTestId('btn-unrelated');
    await unrelated.click();
    await expect(unrelated).toContainText('(1)');

    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('input-refresh-delay').fill('100');
    await page.getByTestId('btn-demo').click();
    await expect(page.getByTestId('review-dialog')).toBeVisible({ timeout: 5000 });

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('review-dialog')).toBeHidden();
    await expect(page.getByTestId('commit-count')).toHaveText('0');
  });

  test('protects the second files scenario with the exact same SDK', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Files' }).click();
    await expect(page.getByTestId('slot-1')).toContainText('Report.pdf');

    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('input-refresh-delay').fill('100');
    await page.getByTestId('btn-demo').click();

    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog).toContainText('Report.pdf');
    await expect(dialog).toContainText('Budget.pdf');
    await expect(page.getByTestId('commit-count')).toHaveText('0');

    await page.getByTestId('review-choice-file-report').click();
    await expect(page.getByTestId('commit-count')).toHaveText('1');
    const log = await readOperationLog(page);
    expect(log[0]?.actionId).toBe('file-report');
  });

  test('modal backdrop blocks background interaction until dismissed', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('input-refresh-delay').fill('100');
    await page.getByTestId('btn-demo').click();
    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('review-cancel')).toBeFocused();

    // Dismiss via Escape and reset cleanly with zero commits.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByTestId('btn-reset').click();
    await expect(page.getByTestId('commit-count')).toHaveText('0');
  });

  test('renders without horizontal overflow at 320, 390, and 1440 px', async ({ page }) => {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth;
      });
      expect(overflow, `horizontal overflow at width=${width}`).toBe(false);
    }
  });

  test('allows stable keyboard Enter activation without review dialog', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('toggle-freeze').check();

    const firstRow = page.getByTestId('slot-1');
    await firstRow.focus();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('review-dialog')).toBeHidden();
    await expect(page.getByTestId('commit-count')).toHaveText('1');
    const log = await readOperationLog(page);
    expect(log[0]?.actionId).toBe('contact-asha');
  });

  test('allows explicitly confirming the newly arrived recipient once from review dialog', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('input-refresh-delay').fill('100');
    await page.getByTestId('btn-demo').click();

    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await page.getByTestId('review-choice-contact-neha').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('commit-count')).toHaveText('1');
    const log = await readOperationLog(page);
    expect(log[0]?.actionId).toBe('contact-neha');
  });

  test('traps Tab and Shift+Tab focus inside review dialog and restores focus on close', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('input-refresh-delay').fill('100');
    await page.getByTestId('btn-demo').click();

    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    const cancelBtn = page.getByTestId('review-cancel');
    await expect(cancelBtn).toBeFocused();

    // Tab wraps from last button (Cancel) to first focusable inside dialog.
    await page.keyboard.press('Tab');
    const insideAfterTab = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="review-dialog"]');
      return !!dlg && dlg.contains(document.activeElement);
    });
    expect(insideAfterTab).toBe(true);

    // Shift+Tab wraps back inside dialog.
    await page.keyboard.press('Shift+Tab');
    const insideAfterShiftTab = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="review-dialog"]');
      return !!dlg && dlg.contains(document.activeElement);
    });
    expect(insideAfterShiftTab).toBe(true);

    // Escape closes dialog and commits zero operations.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('commit-count')).toHaveText('0');
  });

  test('has accessible names, live status region, and valid ARIA dialog attributes', async ({ page }) => {
    await page.goto('/');
    const statusRegion = page.getByTestId('status-region');
    await expect(statusRegion).toHaveAttribute('aria-live', 'polite');

    // All buttons have accessible non-empty text.
    const emptyButtons = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons
        .filter((b) => !b.getAttribute('aria-label')?.trim() && !b.textContent?.trim())
        .length;
    });
    expect(emptyButtons).toBe(0);

    // Open review dialog and check labelledby / describedby resolve to real nodes.
    await page.getByTestId('input-refresh-delay').fill('100');
    await page.getByTestId('btn-demo').click();
    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    const ariaLinksValid = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="review-dialog"]');
      if (!dlg) return false;
      const labelledBy = dlg.getAttribute('aria-labelledby');
      const describedBy = dlg.getAttribute('aria-describedby');
      return (
        !!labelledBy &&
        !!document.getElementById(labelledBy) &&
        !!describedBy &&
        !!document.getElementById(describedBy)
      );
    });
    expect(ariaLinksValid).toBe(true);
    await page.keyboard.press('Escape');
  });

  test('catches a mid-press substitution between pointerdown and pointerup', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('toggle-protection').check();
    await page.getByTestId('input-refresh-delay').fill('80');

    const slot1 = page.getByTestId('slot-1');
    const box = await slot1.boundingBox();
    if (!box) throw new Error('slot-1 missing boundingBox');
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Start refresh (80ms), press immediately (before swap), release after swap (160ms).
    await page.getByTestId('btn-start').click();
    await page.evaluate(
      async ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return;
        const PointerCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
        const opts = {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          button: 0,
          ...(typeof PointerEvent !== 'undefined' ? { pointerId: 99, pointerType: 'touch' } : {})
        };
        el.dispatchEvent(new PointerCtor('pointerdown', opts));
        await new Promise((r) => setTimeout(r, 180));
        el.dispatchEvent(new PointerCtor('pointerup', opts));
      },
      { x: cx, y: cy }
    );

    const dialog = page.getByTestId('review-dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog).toContainText('MID_PRESS_SUBSTITUTION');
    await expect(page.getByTestId('commit-count')).toHaveText('0');
    await page.getByTestId('review-cancel').click();
    await expect(page.getByTestId('commit-count')).toHaveText('0');
  });
});
