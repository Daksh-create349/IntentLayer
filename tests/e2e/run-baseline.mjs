import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}`;
const DELAYS = [40, 80, 120, 160, 250, 300, 350, 400, 450, 500];
const REFRESH_DELAY_MS = 225;

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Preview server did not respond at ${url}`);
}

const server =
  process.platform === 'win32'
    ? spawn(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', 'npm.cmd', 'run', 'preview', '-w', '@intentlayer/lab', '--', '--host', '127.0.0.1', '--port', String(PORT)],
        { cwd: rootDir, stdio: 'ignore' }
      )
    : spawn(
        'npm',
        ['run', 'preview', '-w', '@intentlayer/lab', '--', '--host', '127.0.0.1', '--port', String(PORT)],
        { cwd: rootDir, stdio: 'ignore' }
      );

try {
  await waitForServer(URL);
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    hasTouch: true
  });
  const page = await context.newPage();

  const results = [];

  for (const strategy of ['A_locator', 'B_coordinates', 'C_frozen']) {
    for (const delay of DELAYS) {
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      // Unprotected baseline mode
      const protToggle = page.getByTestId('toggle-protection');
      if (await protToggle.isChecked()) {
        await protToggle.uncheck();
      }
      await page.getByTestId('input-refresh-delay').fill(String(REFRESH_DELAY_MS));

      const freezeToggle = page.getByTestId('toggle-freeze');
      if (strategy === 'C_frozen') {
        await freezeToggle.check();
      } else {
        await freezeToggle.uncheck();
      }

      // Capture first row geometry BEFORE refresh
      const slot1 = page.getByTestId('slot-1');
      const boxBefore = await slot1.boundingBox();
      if (!boxBefore) throw new Error('slot-1 missing boundingBox');
      const cx = boxBefore.x + boxBefore.width / 2;
      const cy = boxBefore.y + boxBefore.height / 2;

      const tStart = await page.evaluate(() => performance.now());
      await page.getByTestId('btn-start').click();
      await page.waitForTimeout(delay);

      const boxAfter = await slot1.boundingBox();
      const swappedBeforeTap = (await page.locator('.slot-list').getAttribute('data-swap-completed')) === 'true';
      const tTap = await page.evaluate(() => performance.now());

      if (strategy === 'A_locator') {
        await page.getByRole('button', { name: /Asha/i }).click();
      } else {
        await page.touchscreen.tap(cx, cy);
      }

      await page.waitForTimeout(40);
      const commits = page.locator('[data-testid="commit-log"] > li');
      const commitCount = await commits.count();
      const actualActionId = commitCount > 0 ? await commits.first().getAttribute('data-action-id') : null;
      const rectUnchanged =
        !!boxAfter &&
        Math.abs(boxBefore.x - boxAfter.x) < 0.5 &&
        Math.abs(boxBefore.y - boxAfter.y) < 0.5 &&
        Math.abs(boxBefore.width - boxAfter.width) < 0.5 &&
        Math.abs(boxBefore.height - boxAfter.height) < 0.5;

      results.push({
        strategy,
        requestedDelayMs: delay,
        observedElapsedMs: Math.round(tTap - tStart),
        scheduledRefreshMs: REFRESH_DELAY_MS,
        swappedBeforeTap,
        actualActionId,
        rectUnchanged,
        commitCount
      });
    }
  }

  await browser.close();

  const artifactsDir = path.join(rootDir, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const outPath = path.join(artifactsDir, 'baseline-results.json');
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        viewport: '390x800 (touch)',
        scheduledRefreshMs: REFRESH_DELAY_MS,
        results
      },
      null,
      2
    )
  );

  const beforeRefreshCoords = results.filter((r) => r.strategy === 'B_coordinates' && !r.swappedBeforeTap);
  const afterRefreshCoords = results.filter((r) => r.strategy === 'B_coordinates' && r.swappedBeforeTap);
  const afterRefreshLocator = results.filter((r) => r.strategy === 'A_locator' && r.swappedBeforeTap);
  const afterRefreshFrozen = results.filter((r) => r.strategy === 'C_frozen');
  const allRectsStable = results.every((r) => r.rectUnchanged);

  console.log('Baseline reproduction complete:', outPath);
  console.log(`- Before-refresh coord taps selecting Asha: ${beforeRefreshCoords.filter((r) => r.actualActionId === 'contact-asha').length}/${beforeRefreshCoords.length}`);
  console.log(`- After-refresh coord taps selecting Neha (reproduced bug): ${afterRefreshCoords.filter((r) => r.actualActionId === 'contact-neha').length}/${afterRefreshCoords.length}`);
  console.log(`- After-refresh named locator selecting Asha: ${afterRefreshLocator.filter((r) => r.actualActionId === 'contact-asha').length}/${afterRefreshLocator.length}`);
  console.log(`- Frozen-order coord taps selecting Asha: ${afterRefreshFrozen.filter((r) => r.actualActionId === 'contact-asha').length}/${afterRefreshFrozen.length}`);
  console.log(`- All button rectangles unchanged: ${allRectsStable}`);
} finally {
  server.kill();
}
