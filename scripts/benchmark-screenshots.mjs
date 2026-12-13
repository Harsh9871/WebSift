import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import esbuild from 'esbuild';

const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 800;

const FIXTURES = [
  'google-home.html',
  'github-repo.html',
  'stackoverflow-questions.html',
  'postman-workspace.html',
  'websift-demo.html',
  'article.html',
  'dashboard.html'
];

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium'
].filter(Boolean);

function findChromeBinary() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Chrome/Chromium binary found. Set CHROME_PATH env var.');
}

/**
 * Parse PNG dimensions directly from the IHDR header chunk.
 * @param {Buffer} pngBuffer
 * @returns {{ width: number, height: number }}
 */
function readPngDimensions(pngBuffer) {
  if (pngBuffer.length < 24 || pngBuffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Invalid PNG buffer');
  }
  return {
    width: pngBuffer.readUInt32BE(16),
    height: pngBuffer.readUInt32BE(20)
  };
}

/**
 * Compute OpenAI Vision high-detail token usage for an image of (width, height).
 * @param {number} width
 * @param {number} height
 * @returns {number}
 */
function computeOpenAiVisionTokens(width, height) {
  let w = width;
  let h = height;
  if (w > 2048 || h > 2048) {
    const scale = 2048 / Math.max(w, h);
    w *= scale;
    h *= scale;
  }
  const minSide = Math.min(w, h);
  if (minSide > 768) {
    const scale = 768 / minSide;
    w *= scale;
    h *= scale;
  }
  const tiles = Math.ceil(w / 512) * Math.ceil(h / 512);
  return 85 + 170 * tiles;
}

/**
 * Compute Anthropic Claude Vision token usage (~(w * h) / 750 after 1568px max-edge clamp).
 * @param {number} width
 * @param {number} height
 * @returns {number}
 */
function computeClaudeVisionTokens(width, height) {
  let w = width;
  let h = height;
  const maxEdge = Math.max(w, h);
  if (maxEdge > 1568) {
    const scale = 1568 / maxEdge;
    w *= scale;
    h *= scale;
  }
  return Math.ceil((w * h) / 750);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.eventWaiters = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(e.error || new Error('WebSocket error')), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
      } else if (msg.method && this.eventWaiters.has(msg.method)) {
        const waiters = this.eventWaiters.get(msg.method);
        this.eventWaiters.delete(msg.method);
        for (const fn of waiters) fn(msg.params);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs = 5000) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      const list = this.eventWaiters.get(method) || [];
      list.push((params) => {
        clearTimeout(timer);
        resolve(params);
      });
      this.eventWaiters.set(method, list);
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime evaluation error');
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function startFixtureServer(fixturesDir) {
  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0].replace(/^\/+/, '');
    const filePath = path.join(fixturesDir, reqPath);
    if (!filePath.startsWith(fixturesDir) || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function launchChrome(chromePath, userDataDir) {
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      'about:blank'
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Timed out starting Chrome: ${stderr}`)), 10000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely (${code}): ${stderr}`));
    });
  });

  return { proc, wsUrl };
}

async function buildBenchHelperBundle() {
  const result = await esbuild.build({
    stdin: {
      contents: `
        import { extractDocument } from './src/content/extractor.js';
        import { normalizeDocument } from './src/core/normalizer.js';
        import { buildSmartLayout } from './src/core/smart-classifier.js';
        import { serializeDocument } from './src/core/serializer.js';
        import { estimateTokens } from './src/core/token-estimator.js';

        globalThis.__WEBSIFT_BENCH__ = function(rawHtml) {
          const domIr = normalizeDocument(extractDocument(document, { mode: 'dom' }));
          const smartIr = buildSmartLayout(normalizeDocument(extractDocument(document, { mode: 'smart' })));
          const domJson = serializeDocument(domIr, 'json').text;
          const smartJson = serializeDocument(smartIr, 'json').text;
          const smartCompact = serializeDocument(smartIr, 'json', { compactJson: true }).text;
          const smartMd = serializeDocument(smartIr, 'markdown').text;
          return {
            rawHtmlTokens: estimateTokens(rawHtml),
            domJsonTokens: estimateTokens(domJson),
            smartJsonTokens: estimateTokens(smartJson),
            smartCompactTokens: estimateTokens(smartCompact),
            smartMdTokens: estimateTokens(smartMd)
          };
        };
      `,
      resolveDir: process.cwd(),
      loader: 'js'
    },
    bundle: true,
    write: false,
    format: 'iife',
    target: ['chrome120']
  });
  return result.outputFiles[0].text;
}

async function main() {
  const chromePath = findChromeBinary();
  const fixturesDir = path.resolve('tests/fixtures');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'websift-bench-'));
  const userDataDir = path.join(tmpRoot, 'profile');
  const outShotsDir = path.join(tmpRoot, 'screenshots');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(outShotsDir, { recursive: true });

  const benchBundle = await buildBenchHelperBundle();
  const { server, baseUrl } = await startFixtureServer(fixturesDir);
  const { proc, wsUrl: browserWs } = await launchChrome(chromePath, userDataDir);

  let client;
  try {
    const versionRes = await fetch(`${browserWs.replace('ws://', 'http://').split('/devtools')[0]}/json/list`);
    const targets = await versionRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No page target found in headless Chrome');
    }

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false
    });

    const rows = [];

    for (const fixture of FIXTURES) {
      const url = `${baseUrl}/${fixture}`;
      const rawHtml = fs.readFileSync(path.join(fixturesDir, fixture), 'utf8');
      const loadPromise = client.waitForEvent('Page.loadEventFired', 5000);
      await client.send('Page.navigate', { url });
      await loadPromise;

      // Consistent lazy-load settlement pass before measuring scrollHeight:
      // steps through the document in 800px increments, waits for images/frames, then resets to y=0.
      // Does not scroll nested overflow containers or pierce inaccessible cross-origin iframes.
      const pageHeight = await client.evaluate(`(async () => {
        const se = document.scrollingElement || document.documentElement;
        let currentHeight = se.scrollHeight;
        for (let y = 0; y < currentHeight; y += ${VIEWPORT_HEIGHT}) {
          window.scrollTo(0, y);
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          currentHeight = se.scrollHeight;
        }
        const imgs = Array.from(document.images || []);
        await Promise.all(imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise((res) => {
            const t = setTimeout(res, 600);
            img.addEventListener('load', () => { clearTimeout(t); res(); }, { once: true });
            img.addEventListener('error', () => { clearTimeout(t); res(); }, { once: true });
          });
        }));
        window.scrollTo(0, 0);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return (document.scrollingElement || document.documentElement).scrollHeight;
      })()`);

      const screenshotCount = Math.max(1, Math.ceil(pageHeight / VIEWPORT_HEIGHT));
      const shots = [];
      let openAiTokensTotal = 0;
      let claudeTokensTotal = 0;

      for (let i = 0; i < screenshotCount; i++) {
        const offsetY = i * VIEWPORT_HEIGHT;
        const sliceHeight = Math.max(1, Math.min(VIEWPORT_HEIGHT, pageHeight - offsetY));
        const shot = await client.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          captureBeyondViewport: true,
          clip: {
            x: 0,
            y: offsetY,
            width: VIEWPORT_WIDTH,
            height: sliceHeight,
            scale: 1
          }
        });
        const buf = Buffer.from(shot.data, 'base64');
        const dims = readPngDimensions(buf);
        const shotPath = path.join(outShotsDir, `${fixture.replace('.html', '')}-${i + 1}.png`);
        fs.writeFileSync(shotPath, buf);

        const openAiTokens = computeOpenAiVisionTokens(dims.width, dims.height);
        const claudeTokens = computeClaudeVisionTokens(dims.width, dims.height);
        openAiTokensTotal += openAiTokens;
        claudeTokensTotal += claudeTokens;

        shots.push({
          index: i + 1,
          offsetY,
          width: dims.width,
          height: dims.height,
          openAiTokens,
          claudeTokens
        });
      }

      await client.evaluate(benchBundle);
      const textStats = await client.evaluate(`globalThis.__WEBSIFT_BENCH__(${JSON.stringify(rawHtml)})`);

      rows.push({
        fixture,
        viewport: `${VIEWPORT_WIDTH}x${VIEWPORT_HEIGHT}`,
        pageHeight,
        screenshotCount,
        shots,
        openAiTokensTotal,
        claudeTokensTotal,
        ...textStats
      });
    }

    console.log(JSON.stringify({ outShotsDir, rows }, null, 2));
  } finally {
    client?.close();
    server.close();
    proc.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
