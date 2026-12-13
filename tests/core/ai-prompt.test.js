import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { extractDocument } from '../../src/content/extractor.js';
import { wrapAsAiPrompt } from '../../src/core/ai-prompt.js';
import { EXTRACTION_MODES, OUTPUT_FORMATS } from '../../src/core/constants.js';
import { normalizeDocument } from '../../src/core/normalizer.js';
import { serializeDocument } from '../../src/core/serializer.js';
import { buildSmartLayout } from '../../src/core/smart-classifier.js';

test('viewportOnly filters out offscreen elements while keeping visible viewport items', () => {
  const dom = new JSDOM(
    `<!doctype html>
    <html>
      <head><title>Viewport Test</title></head>
      <body>
        <main>
          <p id="above">Above viewport</p>
          <p id="inside">Currently visible on screen</p>
          <p id="below">Below fold</p>
        </main>
      </body>
    </html>`,
    { url: 'https://example.com' }
  );
  const win = dom.window;
  const doc = win.document;
  Object.defineProperty(win, 'innerWidth', { value: 1280 });
  Object.defineProperty(win, 'innerHeight', { value: 800 });

  doc.body.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 2000, right: 1280, width: 1280, height: 2000 });
  doc.querySelector('main').getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 2000, right: 1280, width: 1280, height: 2000 });
  doc.getElementById('above').getBoundingClientRect = () => ({ top: -300, left: 0, bottom: -50, right: 500, width: 500, height: 250 });
  doc.getElementById('inside').getBoundingClientRect = () => ({ top: 100, left: 0, bottom: 160, right: 500, width: 500, height: 60 });
  doc.getElementById('below').getBoundingClientRect = () => ({ top: 950, left: 0, bottom: 1100, right: 500, width: 500, height: 150 });

  const ir = normalizeDocument(
    extractDocument(doc, { mode: EXTRACTION_MODES.DOM, viewportOnly: true })
  );
  const json = serializeDocument(ir, OUTPUT_FORMATS.JSON).text;

  assert.equal(json.includes('Above viewport'), false);
  assert.ok(json.includes('Currently visible on screen'));
  assert.equal(json.includes('Below fold'), false);
  assert.equal(ir.page.viewport, '1280x800');
});

test('open modals and aria-invalid controls are captured in DOM and Smart modes', () => {
  const dom = new JSDOM(
    `<!doctype html>
    <html>
      <head><title>Checkout</title></head>
      <body>
        <dialog open aria-label="Payment Error">
          <p>Card declined</p>
          <form>
            <label for="zip">ZIP</label>
            <input id="zip" type="text" value="000" aria-invalid="true" />
            <button type="submit">Retry</button>
          </form>
        </dialog>
      </body>
    </html>`,
    { url: 'https://shop.example.com/checkout' }
  );

  const normalized = normalizeDocument(
    extractDocument(dom.window.document, { mode: EXTRACTION_MODES.SMART })
  );
  const smart = buildSmartLayout(normalized);

  assert.equal(smart.layout[0].type, 'modal');
  assert.equal(smart.layout[0].title, 'Payment Error');
  const form = smart.layout[0].items.find((x) => x.type === 'form');
  assert.equal(form.fields[0].invalid, true);

  const md = serializeDocument(smart, OUTPUT_FORMATS.MARKDOWN).text;
  assert.ok(md.includes('## Modal: Payment Error'));
  assert.ok(md.includes('*(invalid)*'));
});

test('wrapAsAiPrompt builds clean AI agent envelope for Markdown and JSON', () => {
  const prompt = wrapAsAiPrompt('# Heading\n\nBody text', {
    format: OUTPUT_FORMATS.MARKDOWN,
    instruction: 'Explain why this button is disabled.',
    viewportOnly: true,
    docIr: {
      mode: 'smart',
      metadata: {
        title: 'Dashboard',
        url: 'https://app.example.com',
        viewport: '1440x900'
      }
    }
  });

  assert.ok(prompt.startsWith('Explain why this button is disabled.'));
  assert.ok(prompt.includes('Page: Dashboard'));
  assert.ok(prompt.includes('URL: https://app.example.com'));
  assert.ok(prompt.includes('Context: mode: smart | scope: visible viewport | viewport: 1440x900'));
  assert.ok(prompt.includes('```markdown\n# Heading\n\nBody text\n```'));
});
