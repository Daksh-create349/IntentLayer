import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'artifacts', 'packages');
const vendorDir = path.join(rootDir, 'examples', 'vanilla', 'vendor');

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

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(vendorDir, { recursive: true, force: true });
fs.mkdirSync(vendorDir, { recursive: true });

// Build all SDK packages first.
runNpm(['run', 'build:packages'], rootDir);

const packages = ['core', 'dom', 'react'];
const tarballs = [];

for (const pkg of packages) {
  const pkgDir = path.join(rootDir, 'packages', pkg);
  runNpm(['pack', '--pack-destination', outDir], pkgDir);
  const files = fs.readdirSync(outDir).filter((f) => f.startsWith(`intentlayer-${pkg}-`) && f.endsWith('.tgz'));
  if (files.length === 0) {
    throw new Error(`Expected packed tarball for @intentlayer/${pkg}`);
  }
  const tgz = files[0];
  tarballs.push({ pkg, file: tgz, path: path.join(outDir, tgz) });
  if (pkg === 'core' || pkg === 'dom') {
    fs.copyFileSync(path.join(outDir, tgz), path.join(vendorDir, tgz));
  }
}

console.log('\nPacked SDK artifacts:');
for (const t of tarballs) {
  const sizeBytes = fs.statSync(t.path).size;
  console.log(`- @intentlayer/${t.pkg}: ${t.file} (${sizeBytes} bytes)`);
}
