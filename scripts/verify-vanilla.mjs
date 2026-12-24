import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packDir = path.join(rootDir, 'artifacts', 'packages');
const vanillaSrc = path.join(rootDir, 'examples', 'vanilla');

function runNpm(args, cwd) {
  if (process.platform === 'win32') {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd', ...args], {
      cwd,
      stdio: 'inherit'
    });
  } else {
    execFileSync('npm', args, { cwd, stdio: 'inherit' });
  }
}

// Pack first to ensure fresh tarballs.
execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'pack-sdk.mjs')], {
  cwd: rootDir,
  stdio: 'inherit'
});

// Verify inside an isolated temp directory with zero access to monorepo source.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intentlayer-vanilla-verify-'));
try {
  fs.cpSync(vanillaSrc, tmpDir, {
    recursive: true,
    filter: (src) => !src.includes('node_modules') && !src.includes('dist')
  });
  const tmpVendor = path.join(tmpDir, 'vendor');
  fs.mkdirSync(tmpVendor, { recursive: true });
  for (const name of ['intentlayer-core-0.1.0.tgz', 'intentlayer-dom-0.1.0.tgz']) {
    fs.copyFileSync(path.join(packDir, name), path.join(tmpVendor, name));
  }

  // Install purely from packed tarballs.
  runNpm(['install', '--no-audit', '--no-fund'], tmpDir);

  // Smoke-import the packed @intentlayer/core and @intentlayer/dom ESM modules.
  const smokeScript = `
    import { createDecisionEngine } from '@intentlayer/core';
    import { createGuard } from '@intentlayer/dom';
    let t = 1000;
    const engine = createDecisionEngine({ now: () => t, lookbackMs: 300 });
    engine.register({ slotId: 's1', actionId: 'a1', enabled: true, rect: { x: 0, y: 0, width: 100, height: 50 } });
    t = 1500;
    engine.update({ slotId: 's1', actionId: 'a2', enabled: true, rect: { x: 0, y: 0, width: 100, height: 50 } });
    t = 1520;
    engine.handlePointerDown({ pointerId: 1, slotId: 's1', point: { x: 50, y: 25 } });
    t = 1530;
    const d = engine.requestPointerActivation({ pointerId: 1, slotId: 's1', point: { x: 50, y: 25 } });
    if (d.kind !== 'review') throw new Error('Expected review decision, got ' + d.kind);
    if (typeof createGuard !== 'function') throw new Error('Expected createGuard export');
    console.log('VANILLA_TARBALL_SMOKE_OK', d.kind, d.reasons.join(','));
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', smokeScript], {
    cwd: tmpDir,
    stdio: 'inherit'
  });

  console.log(`Verified isolated vanilla consumer in ${tmpDir}`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
