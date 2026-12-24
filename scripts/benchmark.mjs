import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coreDist = path.join(rootDir, 'packages', 'core', 'dist', 'index.js');
const domDist = path.join(rootDir, 'packages', 'dom', 'dist', 'index.js');
const reactDist = path.join(rootDir, 'packages', 'react', 'dist', 'index.js');

if (!fs.existsSync(coreDist)) {
  console.error('Build packages first with: npm run build:packages');
  process.exit(1);
}

const { createDecisionEngine } = await import(pathToFileURL(coreDist).href);

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function dirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else if (entry.name.endsWith('.js')) total += fs.statSync(full).size;
  }
  return total;
}

const WARMUP = 500;
const SAMPLES = 5000;

let clock = 1000;
const engine = createDecisionEngine({
  now: () => clock,
  lookbackMs: 300,
  maxHistoryEntries: 128
});

const rect1 = { x: 20, y: 100, width: 320, height: 64 };
const rect2 = { x: 20, y: 176, width: 320, height: 64 };
const pt1 = { x: 180, y: 132 };

engine.register({ slotId: 'slot-1', actionId: 'a', enabled: true, rect: rect1 });
engine.register({ slotId: 'slot-2', actionId: 'b', enabled: true, rect: rect2 });

// Warm-up
for (let i = 0; i < WARMUP; i += 1) {
  clock += 50;
  engine.handlePointerDown({ pointerId: i, slotId: 'slot-1', point: pt1 });
  clock += 10;
  engine.requestPointerActivation({ pointerId: i, slotId: 'slot-1', point: pt1 });
}

// Measure pure engine stable decision latency
const stableSamples = [];
for (let i = 0; i < SAMPLES; i += 1) {
  clock += 50;
  const t0 = performance.now();
  engine.handlePointerDown({ pointerId: WARMUP + i, slotId: 'slot-1', point: pt1 });
  clock += 10;
  engine.requestPointerActivation({ pointerId: WARMUP + i, slotId: 'slot-1', point: pt1 });
  stableSamples.push((performance.now() - t0) * 1000); // microseconds
}
stableSamples.sort((a, b) => a - b);

// Measure bounded history size under 1000 rapid updates
for (let i = 0; i < 1000; i += 1) {
  clock += 5;
  engine.update({ slotId: 'slot-1', actionId: `act-${i}`, enabled: true, rect: rect1 });
}
const historySizeAfter1000 = engine.getHistorySize();
const overflowFlag = engine.isHistoryInsufficient();

// Measure conflict detection latency (register/update/press/release)
const conflictSamples = [];
for (let i = 0; i < SAMPLES; i += 1) {
  const ce = createDecisionEngine({ now: () => clock, lookbackMs: 300 });
  ce.register({ slotId: 'slot-1', actionId: 'a', enabled: true, rect: rect1 });
  clock += 500;
  ce.update({ slotId: 'slot-1', actionId: 'b', enabled: true, rect: rect1 });
  clock += 25;
  const t0 = performance.now();
  ce.handlePointerDown({ pointerId: 1, slotId: 'slot-1', point: pt1 });
  clock += 15;
  const dec = ce.requestPointerActivation({ pointerId: 1, slotId: 'slot-1', point: pt1 });
  conflictSamples.push((performance.now() - t0) * 1000);
  if (dec.kind !== 'review') throw new Error('Expected review in conflict benchmark');
  ce.destroy();
}
conflictSamples.sort((a, b) => a - b);

const report = {
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus()[0]?.model ?? 'unknown'
  },
  workload: {
    warmup: WARMUP,
    samples: SAMPLES,
    note: 'Pure @intentlayer/core engine only (excludes DOM layout reads and React rendering).'
  },
  bundleBytesJsOnly: {
    core: dirSizeBytes(path.dirname(coreDist)),
    dom: dirSizeBytes(path.dirname(domDist)),
    react: dirSizeBytes(path.dirname(reactDist))
  },
  historyBoundCheck: {
    maxHistoryEntries: 128,
    updatesApplied: 1000,
    retainedEntries: historySizeAfter1000,
    overflowFlagged: overflowFlag
  },
  latencyMicroseconds: {
    stablePressAndRelease: {
      median: Number(percentile(stableSamples, 50).toFixed(2)),
      p95: Number(percentile(stableSamples, 95).toFixed(2))
    },
    conflictPressAndRelease: {
      median: Number(percentile(conflictSamples, 50).toFixed(2)),
      p95: Number(percentile(conflictSamples, 95).toFixed(2))
    }
  }
};

const artifactsDir = path.join(rootDir, 'artifacts');
fs.mkdirSync(artifactsDir, { recursive: true });
fs.writeFileSync(path.join(artifactsDir, 'benchmark.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
