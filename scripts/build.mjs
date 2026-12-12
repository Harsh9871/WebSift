import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const WATCH = process.argv.includes('--watch');

const STATIC_FILES = [
  ['manifest.json', 'manifest.json'],
  ['src/popup/popup.html', 'popup/popup.html'],
  ['src/popup/popup.css', 'popup/popup.css'],
  ['src/options/options.html', 'options/options.html'],
  ['src/options/options.css', 'options/options.css'],
  ['src/offscreen/offscreen.html', 'offscreen/offscreen.html']
];

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copyStaticAssets() {
  for (const [relSrc, relDest] of STATIC_FILES) {
    const srcPath = path.join(ROOT, relSrc);
    const destPath = path.join(DIST, relDest);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
  }
  copyDir(path.join(ROOT, 'public/icons'), path.join(DIST, 'icons'));
}

async function runBuild() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  const common = {
    bundle: true,
    minify: !WATCH,
    sourcemap: WATCH ? 'inline' : false,
    target: ['chrome120'],
    logLevel: 'info'
  };

  // Content script MUST be an IIFE so chrome.scripting.executeScript can inject it cleanly
  // without polluting global scope or requiring web_accessible_resources.
  const contentBuild = {
    ...common,
    entryPoints: [path.join(ROOT, 'src/content/content.js')],
    outfile: path.join(DIST, 'content/content.js'),
    format: 'iife'
  };

  // Service worker, popup, options, and offscreen run in isolated extension pages as ESM.
  const esmBuilds = {
    ...common,
    entryPoints: {
      'background/service-worker': path.join(ROOT, 'src/background/service-worker.js'),
      'popup/popup': path.join(ROOT, 'src/popup/popup.js'),
      'options/options': path.join(ROOT, 'src/options/options.js'),
      'offscreen/offscreen': path.join(ROOT, 'src/offscreen/offscreen.js')
    },
    outdir: DIST,
    format: 'esm',
    splitting: false
  };

  if (WATCH) {
    const ctx1 = await esbuild.context(contentBuild);
    const ctx2 = await esbuild.context(esmBuilds);
    copyStaticAssets();
    await Promise.all([ctx1.watch(), ctx2.watch()]);
    console.log('Watching for changes...');
    return;
  }

  await Promise.all([esbuild.build(contentBuild), esbuild.build(esmBuilds)]);
  copyStaticAssets();
  console.log('Build complete: dist/');
}

runBuild().catch((err) => {
  console.error(err);
  process.exit(1);
});
