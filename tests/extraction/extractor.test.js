import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { extractDocument } from '../../src/content/extractor.js';
import { EXTRACTION_MODES, OUTPUT_FORMATS } from '../../src/core/constants.js';
import { normalizeDocument } from '../../src/core/normalizer.js';
import { serializeDocument } from '../../src/core/serializer.js';

function loadFixture(name, url = 'https://example.com') {
  const html = fs.readFileSync(path.resolve('tests/fixtures', name), 'utf8');
  return new JSDOM(html, { url }).window.document;
}

test('websift-demo fixture matches exact expected JSON tree and Markdown/PlainText outputs in full mode', () => {
  const doc = loadFixture('websift-demo.html', 'https://example.com');
  const rawIr = extractDocument(doc, { mode: EXTRACTION_MODES.FULL });
  const docIr = normalizeDocument(rawIr, { redactEmails: false });

  const jsonParsed = JSON.parse(serializeDocument(docIr, OUTPUT_FORMATS.JSON).text);

  assert.deepEqual(jsonParsed.page, {
    title: 'WebSift Demo',
    language: 'en',
    url: 'https://example.com'
  });

  assert.equal(jsonParsed.content.length, 3);
  assert.deepEqual(jsonParsed.content[0], {
    tag: 'header',
    children: [
      {
        tag: 'nav',
        children: [
          { tag: 'a', text: 'Home', href: 'https://example.com/' },
          { tag: 'a', text: 'Products', href: 'https://example.com/products' }
        ]
      }
    ]
  });

  const section = jsonParsed.content[1].children[0];
  assert.equal(section.tag, 'section');
  assert.deepEqual(section.children[0], { tag: 'h1', text: 'Welcome to WebSift' });
  assert.deepEqual(section.children[1], {
    tag: 'div',
    text: 'Hello developers, this is a DOM extraction demo. Price: ₹500 & Tax: 18%'
  });
  assert.deepEqual(section.children[2], {
    tag: 'div',
    children: [
      { tag: 'p', text: 'First paragraph.' },
      {
        tag: 'p',
        children: [
          { tag: 'text', text: 'Second paragraph with' },
          { tag: 'a', text: 'external link', href: 'https://example.com/' }
        ]
      }
    ]
  });
  assert.deepEqual(section.children[3], {
    tag: 'div',
    children: [
      { tag: 'img', src: 'https://example.com/logo.png', alt: 'WebSift Logo' },
      { tag: 'img', src: 'https://example.com/banner.png', alt: '' },
      { tag: 'img', src: 'https://example.com/missing.png', alt: null }
    ]
  });
  assert.deepEqual(section.children[4], {
    tag: 'ul',
    children: [
      { tag: 'li', text: 'JavaScript' },
      {
        tag: 'li',
        children: [
          { tag: 'text', text: 'Python' },
          {
            tag: 'ul',
            children: [
              { tag: 'li', text: 'Django' },
              { tag: 'li', text: 'FastAPI' }
            ]
          }
        ]
      }
    ]
  });
  assert.deepEqual(section.children[5], {
    tag: 'table',
    children: [
      {
        tag: 'thead',
        children: [
          {
            tag: 'tr',
            children: [
              { tag: 'th', text: 'ID' },
              { tag: 'th', text: 'Name' }
            ]
          }
        ]
      },
      {
        tag: 'tbody',
        children: [
          {
            tag: 'tr',
            children: [
              { tag: 'td', text: '1' },
              { tag: 'td', text: 'Harsh' }
            ]
          },
          {
            tag: 'tr',
            children: [
              { tag: 'td', text: '2' },
              { tag: 'td', text: 'Alex' }
            ]
          }
        ]
      }
    ]
  });
  assert.deepEqual(section.children[6], {
    tag: 'form',
    children: [
      { tag: 'label', text: 'Email' },
      { tag: 'input', type: 'email', value: 'test@example.com' },
      { tag: 'label', text: 'Password' },
      { tag: 'input', type: 'password', value: '[REDACTED]' },
      { tag: 'button', type: 'submit', text: 'Submit' }
    ]
  });
  assert.deepEqual(section.children[7], {
    tag: 'button',
    'aria-label': 'Close dialog',
    text: 'Close dialog'
  });
  assert.deepEqual(section.children[8], {
    tag: 'pre',
    text: 'const sum = (a, b) => a + b;'
  });
  assert.deepEqual(section.children[9], {
    tag: 'blockquote',
    text: 'Good code is readable code.'
  });
  assert.deepEqual(section.children[10], { tag: 'div', text: 'Text before middle text text after.' });
  assert.deepEqual(section.children[11], { tag: 'div', text: 'Deeply nested content.' });
  assert.deepEqual(section.children[12], { tag: 'div', text: 'Product A' });
  assert.deepEqual(jsonParsed.content[2], { tag: 'footer', text: 'Copyright © 2026 WebSift' });

  const md = serializeDocument(docIr, OUTPUT_FORMATS.MARKDOWN).text;
  assert.ok(md.startsWith('# WebSift Demo\n\n**Navigation**\n- [Home](https://example.com/)\n- [Products](https://example.com/products)\n\n---'));
  assert.ok(md.includes('Hello **developers**, this is a *DOM extraction* demo.\n\nPrice: ₹500 & Tax: 18%'));
  assert.ok(md.includes('Second paragraph with [external link](https://example.com/).'));
  assert.ok(
    md.includes(
      '**Images**\n- WebSift Logo: `https://example.com/logo.png`\n- Image: `https://example.com/banner.png`\n- Image (missing alt): `https://example.com/missing.png`'
    )
  );
  assert.ok(md.includes('| ID | Name |\n|---|---|\n| 1 | Harsh |\n| 2 | Alex |'));
  assert.ok(md.includes('**Form**\n- Email: `test@example.com`\n- Password: [REDACTED]\n- Submit button'));
  assert.ok(md.includes('**Button:** Close dialog'));
  assert.ok(md.includes('**Code**\n```javascript\nconst sum = (a, b) => a + b;\n```'));
  assert.ok(md.endsWith('---\n\nCopyright © 2026 WebSift'));

  const plain = serializeDocument(docIr, OUTPUT_FORMATS.PLAINTEXT).text;
  assert.ok(plain.includes('Title: WebSift Demo'));
  assert.ok(plain.includes('Navigation:\n- Home (https://example.com/)\n- Products (https://example.com/products)'));
  assert.ok(plain.includes('ID | Name\n1 | Harsh\n2 | Alex'));
  assert.ok(plain.includes('Password: [REDACTED]'));
  assert.ok(plain.includes('Copyright © 2026 WebSift'));
});

test('article mode extracts article content, strips code gutters/copy button, and skips boilerplate', () => {
  const doc = loadFixture('article.html', 'https://example.com/blog/websift');
  const ir = extractDocument(doc, { mode: EXTRACTION_MODES.ARTICLE });

  assert.equal(ir.mode, EXTRACTION_MODES.ARTICLE);
  assert.equal(ir.page.title, 'Understanding WebSift Architecture');
  assert.equal(ir.page.canonicalUrl, 'https://example.com/blog/websift');

  const combinedText = JSON.stringify(ir.content);
  assert.equal(combinedText.includes('Accept cookies'), false);
  assert.equal(combinedText.includes('Buy Cloud Credits'), false);
  assert.equal(combinedText.includes('window.__secret'), false);
  assert.ok(combinedText.includes('const result = extract(document);'));
  assert.equal(combinedText.includes('1 2'), false);
});

test('smart mode extracts ARIA grids, HTML tables, buttons, and dynamic content warnings', () => {
  const doc = loadFixture('dashboard.html', 'https://app.example.com/ops');
  const ir = extractDocument(doc, { mode: EXTRACTION_MODES.SMART });
  const md = serializeDocument(ir, OUTPUT_FORMATS.MARKDOWN).text;

  assert.ok(md.includes('| Service | Status | Latency |'));
  assert.ok(md.includes('| auth-api | Healthy | 18ms |'));
  assert.ok(md.includes('| Region | Instances \\| Pool |'));
  assert.ok(md.includes('**Button:** Refresh'));
  assert.ok(md.includes('**Button:** Deploy (disabled)'));

  assert.ok(
    ir.page.warnings.some((w) => w.includes('Virtualized list/table')),
    'Expected virtualized list warning'
  );
  assert.ok(
    ir.page.warnings.some((w) => w.includes('lazy-loaded image')),
    'Expected lazy-loaded image warning'
  );
});

test('selection mode extracts only the targeted element subtree', () => {
  const doc = loadFixture('dashboard.html', 'https://app.example.com/ops');
  const tableEl = doc.querySelector('table');
  const ir = extractDocument(doc, { targetElement: tableEl });

  assert.equal(ir.mode, EXTRACTION_MODES.SELECTION);
  assert.equal(ir.content.length, 1);
  assert.equal(ir.content[0].tag, 'table');
});

test('extractor pierces open Shadow DOM components', () => {
  const dom = new JSDOM('<div id="host"></div>', { url: 'https://example.com' });
  const doc = dom.window.document;
  const host = doc.getElementById('host');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<h2>Shadow Title</h2><p>Inside web component</p>';

  const ir = extractDocument(doc, { mode: EXTRACTION_MODES.FULL });
  const json = JSON.stringify(ir.content);
  assert.ok(json.includes('Shadow Title'));
  assert.ok(json.includes('Inside web component'));
});

test('sensitive form fields and hidden content are redacted or excluded during extraction', () => {
  const doc = loadFixture('sensitive-spa.html', 'https://app.example.com/settings');
  const ir = extractDocument(doc, { mode: EXTRACTION_MODES.SMART });
  const serialized = JSON.stringify(ir.content);

  assert.equal(serialized.includes('hunter2'), false);
  assert.equal(serialized.includes('4111111111111111'), false);
  assert.equal(serialized.includes('csrf-secret-999'), false);
  assert.equal(serialized.includes('Hidden admin notes'), false);
  assert.equal(serialized.includes('Native hidden attribute'), false);
  assert.equal(serialized.includes('Decorative background'), false);
  assert.ok(serialized.includes('Acme Corp'));
  assert.ok(serialized.includes('Production'));
  assert.ok(serialized.includes('[REDACTED]'));
});

test('extractor preserves dl/dt/dd, details/summary, colspan tables, strikethrough prices, and form checkboxes', () => {
  const dom = new JSDOM(
    `<!doctype html>
    <html lang="en">
      <head><title>Rich Structure</title></head>
      <body>
        <nav>
          <a href="/home" aria-current="page">Home</a>
          <a href="/home">Home</a>
        </nav>
        <main>
          <div class="tw-wrapper">
            <div class="tw-inner">
              <p>Sale: <del>$99</del> <strong>$49</strong></p>
            </div>
          </div>
          <div role="alert">Maintenance scheduled at 02:00 UTC</div>
          <dl>
            <dt>Latency</dt><dd>12ms</dd>
            <dt>Region</dt><dd>eu-west-1</dd>
          </dl>
          <details open>
            <summary>FAQ: How does caching work?</summary>
            <p>Responses are cached at the edge.</p>
          </details>
          <table>
            <thead><tr><th colspan="2">Summary</th></tr></thead>
            <tbody><tr><td>CPU</td><td>42%</td></tr></tbody>
          </table>
          <form>
            <fieldset>
              <legend>Notifications</legend>
              <label><input type="checkbox" checked /> Email alerts</label>
              <label><input type="checkbox" required /> Accept terms</label>
            </fieldset>
          </form>
          <button aria-expanded="false">More options</button>
        </main>
        <aside><p>Related docs</p></aside>
      </body>
    </html>`,
    { url: 'https://example.com' }
  );

  const ir = normalizeDocument(extractDocument(dom.window.document, { mode: EXTRACTION_MODES.SMART }));
  const md = serializeDocument(ir, OUTPUT_FORMATS.MARKDOWN).text;
  const compact = serializeDocument(ir, OUTPUT_FORMATS.JSON, { compactJson: true });
  const pretty = serializeDocument(ir, OUTPUT_FORMATS.JSON, { compactJson: false });

  // Single-child div wrapper unwrapped cleanly
  const mainNode = ir.content.find((n) => n.tag === 'main');
  assert.equal(mainNode.children[0].tag, 'p');

  // Repeated nav link deduplicated + aria-current preserved (relative URL resolved)
  assert.equal(md.match(/\[Home\]\(https:\/\/example\.com\/home\)/g)?.length, 1);
  assert.ok(md.includes('[Home](https://example.com/home) *(current)*'));

  assert.ok(md.includes('Sale: ~~$99~~ **$49**'));
  assert.ok(md.includes('**Alert:** Maintenance scheduled at 02:00 UTC'));
  assert.ok(md.includes('- **Latency:** 12ms'));
  assert.ok(md.includes('**Details: FAQ: How does caching work?**'));
  assert.ok(md.includes('| Summary |  |\n|---|---|\n| CPU | 42% |'));
  assert.ok(md.includes('**Form: Notifications**\n- [x] Email alerts\n- [ ] Accept terms *(required)*'));
  assert.ok(md.includes('**Button:** More options (collapsed)'));
  assert.ok(md.includes('**Sidebar**\n\nRelated docs'));

  assert.ok(compact.text.length < pretty.text.length);
  assert.equal(compact.text.includes('\n'), false);
  assert.deepEqual(JSON.parse(compact.text), JSON.parse(pretty.text));
});

test('DOM mode collapses meaningless div chains, detects file tabs and code-editor textareas, preserves attributes, and enforces depth limit', () => {
  const dom = new JSDOM(
    `<!doctype html>
    <html lang="en">
      <head><title>DOM Mode Precision</title></head>
      <body>
        <main>
          <div><div><div><button title="Run preview">Preview</button></div></div></div>
          <div role="tablist">
            <button role="tab" aria-selected="true">index.html</button>
            <button role="tab">styles.css</button>
          </div>
          <div class="unmarked-tabs">
            <span>alpha.js</span>
            <span>beta.js</span>
          </div>
          <textarea data-language="html" placeholder="Write HTML" readonly>&lt;div&gt;Hi&lt;/div&gt;</textarea>
          <div aria-label="Status region" role="region">
            <div><p>Healthy</p></div>
          </div>
          <div id="deep"><div><div><div><div><p>Too deep</p></div></div></div></div></div>
        </main>
      </body>
    </html>`,
    { url: 'https://example.com' }
  );

  const ir = normalizeDocument(
    extractDocument(dom.window.document, {
      mode: EXTRACTION_MODES.DOM,
      settings: { extraction: { maxDepth: 4 } }
    })
  );
  const parsed = JSON.parse(serializeDocument(ir, OUTPUT_FORMATS.JSON).text);
  const mainChildren = parsed.content[0].children;

  // 1. Consecutive div->div chains collapsed while preserving immediate container in DOM mode
  assert.deepEqual(mainChildren[0], {
    tag: 'div',
    children: [
      {
        tag: 'button',
        title: 'Run preview',
        text: 'Preview'
      }
    ]
  });

  // 2. Tabs preserve established active state and omit unestablished active state
  assert.deepEqual(mainChildren[1], {
    tag: 'div',
    role: 'tablist',
    children: [
      { tag: 'tab', active: true, text: 'index.html' },
      { tag: 'tab', text: 'styles.css' }
    ]
  });
  assert.deepEqual(mainChildren[2], {
    tag: 'div',
    children: [
      { tag: 'tab', text: 'alpha.js' },
      { tag: 'tab', text: 'beta.js' }
    ]
  });

  // 3. Code-editor textarea distinguished from ordinary input
  assert.deepEqual(mainChildren[3], {
    tag: 'textarea',
    role: 'code-editor',
    language: 'html',
    placeholder: 'Write HTML',
    readonly: true,
    value: '<div>Hi</div>'
  });

  // 4. Div with meaningful aria-label + role is NOT collapsed
  assert.equal(mainChildren[4].tag, 'div');
  assert.equal(mainChildren[4].role, 'region');
  assert.equal(mainChildren[4]['aria-label'], 'Status region');

  // 5. Depth limit triggers clean truncation + warning
  assert.ok(parsed.page.warnings.some((w) => w.includes('maxDepth: 4')));
});
