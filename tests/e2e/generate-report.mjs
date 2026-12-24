import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const defaultInput = path.join(rootDir, 'artifacts', 'report.json');
const defaultOutput = path.join(rootDir, 'artifacts', 'report.html');

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderHtmlReport(report) {
  const s = report.summary ?? {};
  const rows = (report.trials ?? [])
    .map((t) => {
      const cls = t.outcome === 'wrong_commit' ? 'bad' : t.outcome === 'review_caught' ? 'warn' : 'ok';
      return `<tr class="${cls}">
        <td>${escapeHtml(t.mode)}</td>
        <td>${escapeHtml(t.scenario)}</td>
        <td>${escapeHtml(t.requestedDelayMs ?? 'n/a')}</td>
        <td>${escapeHtml(t.swapObservedBeforeTap ?? 'n/a')}</td>
        <td>${escapeHtml(t.scriptedGoal)}</td>
        <td>${escapeHtml(t.decision)}</td>
        <td>${escapeHtml(t.finalActionId ?? 'none')}</td>
        <td>${escapeHtml(t.commitCount)}</td>
        <td>${escapeHtml(t.outcome)}</td>
      </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>IntentLayer Simulated Evaluation Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f6f4ef; color: #16171a; max-width: 1100px; margin: 0 auto; padding: 24px; }
    h1 { margin-top: 0; }
    .meta { color: #4b5059; font-size: 14px; margin-bottom: 16px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 20px; }
    .card { background: #fff; border: 1px solid #d5cfc3; border-radius: 8px; padding: 12px; }
    .card strong { display: block; font-size: 22px; }
    .card span { font-size: 12px; color: #4b5059; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #d5cfc3; font-size: 13px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #efeae0; text-align: left; }
    tr.bad td { background: #fee2e2; }
    tr.warn td { background: #fef3c7; }
    code { background: #efeae0; padding: 2px 5px; border-radius: 4px; }
    .note { margin-top: 16px; font-size: 13px; color: #4b5059; }
  </style>
</head>
<body>
  <h1>IntentLayer Simulated Evaluation Report</h1>
  <p class="meta">All results are local simulations with fictional data. Platform: <code>${escapeHtml(report.environment?.platform)}</code> · Browser: <code>${escapeHtml(report.environment?.browser)}</code> · Viewport: <code>${escapeHtml(report.environment?.viewport)}</code> · Generated: <code>${escapeHtml(report.generatedAt)}</code></p>
  <p class="meta">Replay command: <code>${escapeHtml(report.replayCommand)}</code></p>
  <div class="cards">
    <div class="card"><strong>${escapeHtml(s.totalTrials ?? 0)}</strong><span>Total simulated trials</span></div>
    <div class="card"><strong>${escapeHtml(s.wrongCommits ?? 0)} / ${escapeHtml(s.unguardedOrConflictDenom ?? 0)}</strong><span>Wrong commits</span></div>
    <div class="card"><strong>${escapeHtml(s.stableCaseReviews ?? 0)} / ${escapeHtml(s.stableDenom ?? 0)}</strong><span>Stable-case reviews</span></div>
    <div class="card"><strong>${escapeHtml(s.missedConflicts ?? 0)}</strong><span>Missed conflicts</span></div>
    <div class="card"><strong>${escapeHtml(s.cancelledTrials ?? 0)}</strong><span>Cancelled trials (not completed)</span></div>
    <div class="card"><strong>${escapeHtml(s.unresolvedReviews ?? 0)}</strong><span>Unresolved reviews</span></div>
    <div class="card"><strong>${escapeHtml(s.extraCommits ?? 0)}</strong><span>Extra commits</span></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Mode</th>
        <th>Scenario</th>
        <th>Delay (ms)</th>
        <th>Swap before tap</th>
        <th>Scripted goal (evaluator only)</th>
        <th>Decision</th>
        <th>Final action</th>
        <th>Commits</th>
        <th>Outcome</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="note">Note: Cancelled and unresolved trials are never counted as successful completions. Scripted goals are only used by the evaluator and never passed to the detector.</p>
</body>
</html>`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputPath = process.argv[2] ? path.resolve(process.argv[2]) : defaultInput;
  const outputPath = process.argv[3] ? path.resolve(process.argv[3]) : defaultOutput;
  if (!fs.existsSync(inputPath)) {
    console.error(`Input report not found: ${inputPath}`);
    process.exit(1);
  }
  const report = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, renderHtmlReport(report));
  console.log(`Generated HTML report: ${outputPath}`);
}
