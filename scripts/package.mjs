import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const outName = `${pkg.name}-v${pkg.version}.zip`;
const outPath = path.join(ROOT, outName);

if (!fs.existsSync(path.join(DIST, 'manifest.json'))) {
  throw new Error('dist/manifest.json not found. Run npm run build first.');
}

fs.rmSync(outPath, { force: true });
execFileSync('zip', ['-r', '-q', outPath, '.'], { cwd: DIST, stdio: 'inherit' });
const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Packaged ${outName} (${sizeKb} KB)`);
