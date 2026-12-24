import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { renderHtmlReport } from './generate-report.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}`;
const REFRESH_DELAY_MS = 225;
const DELAYS = [80, 160, 250, 300, 350, 450, 700];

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

  const trials = [];

  for (const mode of ['unguarded', 'guarded']) {
    for (const delay of DELAYS) {
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      const protToggle = page.getByTestId('toggle-protection');
      if (mode === 'guarded') {
        if (!(await protToggle.isChecked())) await protToggle.check();
      } else {
        if (await protToggle.isChecked()) await protToggle.uncheck();
      }
      await page.getByTestId('input-refresh-delay').fill(String(REFRESH_DELAY_MS));

      const slot1 = page.getByTestId('slot-1');
      const box = await slot1.boundingBox();
      if (!box) throw new Error('Missing slot-1 box');
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;

      await page.getByTestId('btn-start').click();
      await page.waitForTimeout(delay);

      const swapObservedBeforeTap =
        (await page.locator('.slot-list').getAttribute('data-swap-completed')) === 'true';

      await page.touchscreen.tap(cx, cy);
      await page.waitForTimeout(40);

      const dialogVisible = await page.getByTestId('review-dialog').isVisible().catch(() => false);
      const commits = page.locator('[data-testid="commit-log"] > li');
      let commitCount = await commits.count();
      let finalActionId = commitCount > 0 ? await commits.first().getAttribute('data-action-id') : null;
      let decision = dialogVisible ? 'review' : 'allow';
      let outcome = 'ok';

      if (dialogVisible) {
        // Unresolved until user decides; cancel in sweep to avoid faking completion.
        outcome = 'review_caught';
        await page.getByTestId('review-cancel').click();
        commitCount = await commits.count();
        finalActionId = null;
      } else if (swapObservedBeforeTap && finalActionId === 'contact-neha') {
        outcome = mode === 'guarded' ? 'missed_conflict_after_lookback' : 'wrong_commit';
      } else if (!swapObservedBeforeTap && finalActionId === 'contact-asha') {
        outcome = 'ok';
      }

      trials.push({
        mode,
        scenario: 'contacts',
        requestedDelayMs: delay,
        swapObservedBeforeTap,
        scriptedGoal: 'contact-asha',
        decision,
        finalActionId,
        commitCount,
        outcome
      });
    }
  }

  // Also record a frozen-order stable trial in guarded mode.
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('toggle-protection').check();
  await page.getByTestId('toggle-freeze').check();
  const sbox = await page.getByTestId('slot-1').boundingBox();
  if (!sbox) throw new Error('Missing slot-1 box');
  await page.getByTestId('btn-start').click();
  await page.waitForTimeout(50);
  await page.touchscreen.tap(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
  await page.waitForTimeout(40);
  const stableDialog = await page.getByTestId('review-dialog').isVisible().catch(() => false);
  const stableCommits = await page.locator('[data-testid="commit-log"] > li').count();
  trials.push({
    mode: 'guarded-frozen',
    scenario: 'contacts',
    requestedDelayMs: 50,
    swapObservedBeforeTap: false,
    scriptedGoal: 'contact-asha',
    decision: stableDialog ? 'review' : 'allow',
    finalActionId: stableCommits > 0 ? await page.locator('[data-testid="commit-log"] > li').first().getAttribute('data-action-id') : null,
    commitCount: stableCommits,
    outcome: stableDialog ? 'stable_case_review' : 'ok'
  });

  await browser.close();

  const summary = {
    totalTrials: trials.length,
    unguardedOrConflictDenom: trials.filter((t) => t.swapObservedBeforeTap).length,
    wrongCommits: trials.filter((t) => t.outcome === 'wrong_commit').length,
    stableDenom: trials.filter((t) => !t.swapObservedBeforeTap && t.mode.startsWith('guarded')).length,
    stableCaseReviews: trials.filter((t) => t.outcome === 'stable_case_review').length,
    missedConflicts: trials.filter((t) => t.outcome === 'missed_conflict_after_lookback').length,
    cancelledTrials: trials.filter((t) => t.outcome === 'review_caught').length,
    unresolvedReviews: 0,
    extraCommits: trials.filter((t) => t.commitCount > 1).length
  };

  const report = {
    generatedAt: new Date().toISOString(),
    environment: {
      platform: process.platform,
      browser: 'chromium',
      viewport: '390x800 (touch)',
      node: process.version
    },
    replayCommand: 'npm run e2e:sweep',
    summary,
    trials
  };

  const artifactsDir = path.join(rootDir, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const jsonPath = path.join(artifactsDir, 'report.json');
  const htmlPath = path.join(artifactsDir, 'report.html');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(htmlPath, renderHtmlReport(report));
  console.log(`Generated sweep reports:\n- ${jsonPath}\n- ${htmlPath}`);
  console.log(JSON.stringify(summary, null, 2));
} finally {
  server.kill();
}
