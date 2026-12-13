import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { extractDocument } from '../../src/content/extractor.js';
import { EXTRACTION_MODES, OUTPUT_FORMATS } from '../../src/core/constants.js';
import { normalizeDocument } from '../../src/core/normalizer.js';
import { serializeDocument } from '../../src/core/serializer.js';
import { buildSmartLayout } from '../../src/core/smart-classifier.js';
import { estimateTokens } from '../../src/core/token-estimator.js';

function loadIdeFixture() {
  const html = fs.readFileSync(path.resolve('tests/fixtures/ide-app.html'), 'utf8');
  return new JSDOM(html, { url: 'https://onecompiler.com/html' }).window.document;
}

test('Smart Mode classifies toolbar, merged file-tabs+editor, preview, console, settings, navigation, and form associations', () => {
  const doc = loadIdeFixture();
  const normalized = normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.SMART }));
  const smart = buildSmartLayout(normalized);

  assert.equal(smart.mode, 'smart');
  assert.deepEqual(smart.metadata, {
    title: 'HTML Online Editor',
    url: 'https://onecompiler.com/html',
    language: 'en',
    rawHtmlBytes: smart.metadata.rawHtmlBytes,
    rawEstimatedTokens: smart.metadata.rawEstimatedTokens
  });

  const jsonStr = serializeDocument(smart, OUTPUT_FORMATS.JSON).text;
  const parsed = JSON.parse(jsonStr);

  // Default values must be omitted
  assert.equal(jsonStr.includes('"disabled": false'), false);
  assert.equal(jsonStr.includes('"sensitive": false'), false);
  assert.equal(jsonStr.includes('"category"'), false);

  const byType = Object.fromEntries(parsed.layout.map((item) => [item.type, item]));

  // 1. Toolbar
  assert.deepEqual(byType.toolbar, {
    type: 'toolbar',
    items: ['AI', 'HTML', 'Run', 'Save', 'Login']
  });

  // 2. File tabs + Monaco editor merged (not paragraphs, not a fake form!)
  assert.deepEqual(byType.editor, {
    type: 'editor',
    language: 'html',
    files: [
      { name: 'index.html', active: true },
      { name: 'styles.css' },
      { name: 'script.js' }
    ],
    content: '<div class="card">Hello</div>'
  });

  // 3. Preview with exceptional disabled states preserved
  assert.deepEqual(byType.preview, {
    type: 'preview',
    actions: [
      'Preview',
      'AI Agent',
      { label: 'Back', disabled: true },
      { label: 'Forward', disabled: true },
      'Reload page'
    ],
    address: '/'
  });

  // 4. Console
  assert.deepEqual(byType.console, {
    type: 'console',
    status: 'Ready',
    actions: ['Console settings']
  });

  // 5. Settings
  assert.deepEqual(byType.settings, {
    type: 'settings',
    theme: 'Light'
  });

  // 6. Form with external form="feedbackForm" submit button attached & required preserved
  assert.deepEqual(byType.form, {
    type: 'form',
    fields: [{ label: 'Note', type: 'text', value: 'Looks good', required: true }],
    actions: ['Send Feedback'],
    submitTarget: '#feedbackForm'
  });

  // 7. Navigation
  assert.deepEqual(byType.navigation, {
    type: 'navigation',
    items: ['Wiki']
  });

  // 8. Markdown & Plain Text rendering of Smart Mode
  const md = serializeDocument(smart, OUTPUT_FORMATS.MARKDOWN).text;
  assert.ok(md.includes('**Toolbar:** AI · HTML · Run · Save · Login'));
  assert.ok(md.includes('## Editor (`html`)'));
  assert.ok(md.includes('`index.html` *(active)*, `styles.css`, `script.js`'));
  assert.ok(md.includes('Back *(disabled)*'));

  const plain = serializeDocument(smart, OUTPUT_FORMATS.PLAINTEXT).text;
  assert.ok(plain.includes('Toolbar: AI | HTML | Run | Save | Login'));
  assert.ok(plain.includes('Editor (html):'));
});

test('Smart Mode groups standalone filename paragraphs without role=tablist into file-tabs + code-editor', () => {
  const dom = new JSDOM(
    `<!doctype html>
    <html>
      <head><title>Code Sandbox</title></head>
      <body>
        <main>
          <div class="tabs">
            <p class="active">app.py</p>
            <p>utils.py</p>
          </div>
          <form>
            <textarea spellcheck="false">def greet():\n    return "hi"</textarea>
          </form>
        </main>
      </body>
    </html>`,
    { url: 'https://sandbox.example.com' }
  );

  const normalized = normalizeDocument(extractDocument(dom.window.document, { mode: 'smart' }));
  const smart = buildSmartLayout(normalized);

  assert.equal(smart.layout.length, 1);
  assert.equal(smart.layout[0].type, 'editor');
  assert.equal(smart.layout[0].language, 'python');
  assert.deepEqual(smart.layout[0].files, [
    { name: 'app.py', active: true },
    { name: 'utils.py' }
  ]);
  assert.ok(smart.layout[0].content.includes('def greet():'));
});

test('Smart Mode achieves meaningful token reduction vs raw DOM tree while retaining context', () => {
  const doc = loadIdeFixture();
  const domIr = normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.DOM }));
  const smartIr = buildSmartLayout(
    normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.SMART }))
  );

  const domTokens = estimateTokens(serializeDocument(domIr, OUTPUT_FORMATS.JSON).text);
  const smartTokens = estimateTokens(serializeDocument(smartIr, OUTPUT_FORMATS.JSON).text);

  assert.ok(
    smartTokens < domTokens,
    `Expected Smart Mode (${smartTokens} tokens) to be more compact than DOM Mode (${domTokens} tokens)`
  );
});

test('Google homepage benchmark redacts PII, drops empty img src, avoids duplicate text, collapses div-a wrappers, and classifies search_interface', () => {
  const html = fs.readFileSync(path.resolve('tests/fixtures/google-home.html'), 'utf8');
  const doc = new JSDOM(html, { url: 'https://www.google.com' }).window.document;

  const domIr = normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.DOM }));
  const domJson = serializeDocument(domIr, OUTPUT_FORMATS.JSON).text;
  const domParsed = JSON.parse(domJson);

  // 1. Personal account email & name redacted by default
  assert.equal(domJson.includes('jane.doe.personal@gmail.com'), false);
  assert.equal(domJson.includes('Jane Doe'), false);
  assert.ok(domJson.includes('Google Account: [REDACTED]'));

  // 2. Empty img src omitted (only alt: "Google" retained)
  const logoImg = domParsed.content[0].children.find((n) => n.tag === 'img');
  assert.deepEqual(logoImg, { tag: 'img', alt: 'Google' });

  // 3. Language section has children without duplicate parent text
  const langDiv = domParsed.content[0].children.find(
    (n) => n.tag === 'div' && n.children?.[0]?.text === 'Google offered in:'
  );
  assert.ok(langDiv);
  assert.equal(langDiv.text, undefined);

  // 4. Smart Mode classifies search_interface & link_group compactly
  const smartIr = buildSmartLayout(
    normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.SMART }))
  );
  const smartJson = serializeDocument(smartIr, OUTPUT_FORMATS.JSON).text;
  const smartParsed = JSON.parse(smartJson);

  const searchUi = smartParsed.layout.find((x) => x.type === 'search_interface');
  assert.deepEqual(searchUi, {
    type: 'search_interface',
    input: { element: 'textarea' },
    actions: [
      'Add files, tools, and select a model',
      'Search by voice',
      'Search by image',
      'AI Mode',
      'Create images',
      'Ask about files',
      'Brainstorm',
      "I'm Feeling Lucky"
    ]
  });

  const langGroup = smartParsed.layout.find((x) => x.type === 'link_group');
  assert.deepEqual(langGroup, {
    type: 'link_group',
    label: 'Google offered in:',
    items: ['हिन्दी', 'বাংলা', 'தமிழ்']
  });

  assert.ok(estimateTokens(smartJson) < estimateTokens(domJson));
});
