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

function runFixture(file, url) {
  const html = fs.readFileSync(path.resolve('tests/fixtures', file), 'utf8');
  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;
  const beforeHtml = doc.documentElement.outerHTML;

  const domIr = normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.DOM }));
  const smartIr = buildSmartLayout(
    normalizeDocument(extractDocument(doc, { mode: EXTRACTION_MODES.SMART }))
  );

  // Privacy & Integrity invariant: extraction must never mutate the live DOM
  assert.equal(doc.documentElement.outerHTML, beforeHtml);

  return {
    rawHtml: html,
    domIr,
    smartIr,
    domJson: serializeDocument(domIr, OUTPUT_FORMATS.JSON).text,
    smartJson: serializeDocument(smartIr, OUTPUT_FORMATS.JSON).text,
    smartMd: serializeDocument(smartIr, OUTPUT_FORMATS.MARKDOWN).text,
    domMd: serializeDocument(domIr, OUTPUT_FORMATS.MARKDOWN).text
  };
}

test('Google regression: PII redacted, empty img src omitted, no duplicate parent+child text, search_interface classified', () => {
  const res = runFixture('google-home.html', 'https://www.google.com');
  const domParsed = JSON.parse(res.domJson);
  const smartParsed = JSON.parse(res.smartJson);

  assert.equal(res.domJson.includes('jane.doe.personal@gmail.com'), false);
  assert.ok(res.domJson.includes('Google Account: [REDACTED]'));

  const logo = domParsed.content[0].children.find((n) => n.tag === 'img');
  assert.deepEqual(logo, { tag: 'img', alt: 'Google' });

  const langDiv = domParsed.content[0].children.find(
    (n) => n.tag === 'div' && n.children?.[0]?.text === 'Google offered in:'
  );
  assert.ok(langDiv);
  assert.equal(langDiv.text, undefined);

  assert.ok(smartParsed.layout.some((item) => item.type === 'search_interface'));
  assert.ok(smartParsed.layout.some((item) => item.type === 'link_group'));
  assert.ok(estimateTokens(res.smartJson) < estimateTokens(res.domJson));
});

test('GitHub regression: relative links resolved, signed-in user redacted, collapsed details skipped with warning, Copilot & issue cards preserved', () => {
  const res = runFixture('github-repo.html', 'https://github.com/acme/websift');

  // Relative links resolved against page URL
  assert.ok(res.domJson.includes('https://github.com/acme/websift/issues/42'));
  assert.ok(res.domJson.includes('https://github.com/acme/websift/pulls'));

  // Logged-in account redacted
  assert.equal(res.domJson.includes('octocat_dev'), false);
  assert.ok(res.domJson.includes('Signed in as [REDACTED]'));

  // Collapsed <details> body is NOT claimed as visible; warning surfaced
  assert.equal(res.domJson.includes('git clone https://github.com/acme/websift.git'), false);
  assert.ok(res.domIr.page.warnings.some((w) => w.includes('Collapsed <details>')));

  // Unrelated metadata labels are not concatenated without separation
  assert.equal(res.domJson.includes('bughigh-priority'), false);

  // Smart Mode preserves Copilot aside & issue cards
  const smartParsed = JSON.parse(res.smartJson);
  assert.ok(smartParsed.layout.some((n) => n.type === 'sidebar'));
  assert.ok(res.smartMd.includes('Fix duplicate text in parent containers'));
  assert.ok(estimateTokens(res.smartJson) < estimateTokens(res.domJson));
});

test('Stack Overflow regression: legitimate repeated "0 votes" / "0 answers" preserved across separate cards without concatenating tags', () => {
  const res = runFixture('stackoverflow-questions.html', 'https://stackoverflow.com/questions');

  // Both question cards keep their separate "0 votes" and "0 answers" elements!
  assert.equal(res.domJson.match(/"0 votes"/g)?.length, 2);
  assert.equal(res.domJson.match(/"0 answers"/g)?.length, 2);

  // Tags & stats are discrete, not concatenated like "0 votes0 answers" or "javascriptshadow-dom"
  assert.equal(res.domJson.includes('0 votes0 answers'), false);
  assert.equal(res.domJson.includes('javascriptshadow-dom'), false);

  // Relative links resolved cleanly
  assert.ok(res.domJson.includes('https://stackoverflow.com/questions/101/dom-traversal-shadow-root'));
  assert.ok(res.domJson.includes('https://stackoverflow.com/users/11/dev-user'));

  // Smart Mode groups question cards into card_list
  const smartParsed = JSON.parse(res.smartJson);
  const cardList = smartParsed.layout.find((n) => n.type === 'card_list');
  assert.ok(cardList, 'Expected Smart Mode to group Stack Overflow questions into card_list');
  assert.equal(cardList.items.length, 2);
  assert.equal(cardList.items[0].title, 'How to traverse open Shadow DOM cleanly?');
});

test('Postman regression: invalid links omit href without inventing URLs, passwords redacted, busy & cross-origin iframe reported', () => {
  const res = runFixture('postman-workspace.html', 'https://web.postman.co/workspace/core');
  const domParsed = JSON.parse(res.domJson);

  // Invalid links (#, javascript:void(0), missing href) preserve text and omit href
  const navLinks = domParsed.content[0].children[0].children;
  assert.deepEqual(navLinks[0], {
    tag: 'a',
    text: 'Workspaces',
    href: 'https://web.postman.co/workspace/core'
  });
  assert.deepEqual(navLinks[1], { tag: 'a', text: 'Explore' });
  assert.deepEqual(navLinks[2], { tag: 'a', text: 'Reports' });
  assert.deepEqual(navLinks[3], { tag: 'a', text: 'Upgrade Plan' });
  assert.equal(res.domJson.includes('javascript:void(0)'), false);

  // Password field never leaked
  assert.equal(res.domJson.includes('pm_secret_live_987654'), false);
  assert.ok(res.domJson.includes('[REDACTED]'));

  // Cross-origin iframe & aria-busy warnings reported
  assert.ok(res.domIr.page.warnings.some((w) => w.includes('cross-origin iframe')));
  assert.ok(res.domIr.page.warnings.some((w) => w.includes('aria-busy="true"')));

  // Activity cards preserved cleanly in Smart Mode
  const smartParsed = JSON.parse(res.smartJson);
  const activitySection = smartParsed.layout.find((n) => n.type === 'section');
  assert.ok(activitySection);
  const cardList = activitySection.items.find((n) => n.type === 'card_list');
  assert.ok(cardList);
  assert.equal(cardList.items.length, 2);
});
