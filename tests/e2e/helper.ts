import type { Page } from '@playwright/test';

export interface CapturedTarget {
  readonly actionId: string | null;
  readonly slotId: string | null;
  readonly rect: { x: number; y: number; width: number; height: number };
  readonly center: { x: number; y: number };
}

export interface OperationLogEntry {
  readonly actionId: string;
  readonly text: string;
}

/**
 * Reusable Playwright helper for capturing a target's pre-change coordinates
 * and logical ID, triggering a refresh action, replaying the original point,
 * and reading the host's append-only simulated operation log.
 *
 * Never sends real messages or submits real operations.
 */
export async function captureTarget(page: Page, selector: string): Promise<CapturedTarget> {
  const locator = page.locator(selector).first();
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error(`Target not visible or has no bounding box: ${selector}`);
  }
  const actionId = await locator.getAttribute('data-action-id');
  const slotId = await locator.getAttribute('data-slot-id');
  return {
    actionId,
    slotId,
    rect: { x: box.x, y: box.y, width: box.width, height: box.height },
    center: { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  };
}

export async function readOperationLog(page: Page): Promise<OperationLogEntry[]> {
  const items = page.locator('[data-testid="commit-log"] > li');
  const count = await items.count();
  const entries: OperationLogEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    const item = items.nth(i);
    const actionId = (await item.getAttribute('data-action-id')) ?? '';
    const text = (await item.innerText()).replace(/\s+/g, ' ').trim();
    entries.push({ actionId, text });
  }
  return entries;
}

export async function tapPointWithPointer(
  page: Page,
  point: { x: number; y: number },
  pointerType: 'touch' | 'mouse' = 'touch',
  holdMs = 15
): Promise<void> {
  await page.evaluate(
    async ({ x, y, pType, hold }) => {
      const target = document.elementFromPoint(x, y);
      if (!target) return;
      const PointerCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
      const opts = {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        button: 0,
        ...(typeof PointerEvent !== 'undefined' ? { pointerId: 7, pointerType: pType } : {})
      };
      target.dispatchEvent(new PointerCtor('pointerdown', opts));
      await new Promise((resolve) => setTimeout(resolve, hold));
      target.dispatchEvent(new PointerCtor('pointerup', opts));
    },
    { x: point.x, y: point.y, pType: pointerType, hold: holdMs }
  );
}

export async function installClsObserver(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as {
      __ilClsEntries?: number;
      __ilClsSupported?: boolean;
    };
    win.__ilClsEntries = 0;
    try {
      if (typeof PerformanceObserver === 'undefined') {
        win.__ilClsSupported = false;
        return;
      }
      const supported = PerformanceObserver.supportedEntryTypes ?? [];
      if (!supported.includes('layout-shift')) {
        win.__ilClsSupported = false;
        return;
      }
      win.__ilClsSupported = true;
      const observer = new PerformanceObserver((list) => {
        win.__ilClsEntries = (win.__ilClsEntries ?? 0) + list.getEntries().length;
      });
      observer.observe({ type: 'layout-shift', buffered: true });
    } catch {
      win.__ilClsSupported = false;
    }
  });
}

export async function readClsDiagnostic(page: Page): Promise<number | 'unavailable'> {
  return page.evaluate(() => {
    const win = window as unknown as {
      __ilClsEntries?: number;
      __ilClsSupported?: boolean;
    };
    if (!win.__ilClsSupported) return 'unavailable';
    return win.__ilClsEntries ?? 0;
  });
}
