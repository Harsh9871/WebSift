import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFilters } from '../../src/core/filters.js';
import { serializeDocument } from '../../src/core/serializer.js';
import { computeStats, estimateTokens } from '../../src/core/token-estimator.js';
import { BLOCK_CATEGORIES, OUTPUT_FORMATS } from '../../src/core/constants.js';

const IR = {
  version: '1.0',
  mode: 'smart',
  page: {
    title: 'Test Page',
    language: 'en',
    url: 'https://example.com',
    rawHtmlBytes: 4000,
    rawEstimatedTokens: 1000
  },
  content: [
    {
      tag: 'nav',
      _category: BLOCK_CATEGORIES.NAVIGATION,
      children: [{ tag: 'a', text: 'Home', href: '/' }]
    },
    {
      tag: 'p',
      text: 'Body copy with link',
      _markdown: 'Body copy with [link](https://example.com/a)',
      _category: BLOCK_CATEGORIES.MAIN
    },
    {
      tag: 'img',
      alt: 'Chart',
      src: 'https://example.com/c.png',
      _category: BLOCK_CATEGORIES.MEDIA
    },
    {
      tag: 'button',
      text: 'Save',
      _category: BLOCK_CATEGORIES.INTERACTIVE
    },
    {
      tag: 'form',
      _category: BLOCK_CATEGORIES.INTERACTIVE,
      children: [
        { tag: 'label', text: 'Query' },
        { tag: 'input', type: 'text', value: '' }
      ]
    }
  ]
};

test('applyFilters toggles categories, links, metadata, and keyword search cleanly', () => {
  const noNav = applyFilters(IR, { includeNavigation: false });
  assert.equal(noNav.content.some((b) => b.tag === 'nav'), false);
  assert.equal(noNav.content.length, 4);

  const onlyParagraph = applyFilters(IR, {
    includeNavigation: false,
    includeLinks: false,
    includeImages: false,
    includeButtons: false,
    includeForms: false,
    includeMetadata: false
  });
  assert.equal(onlyParagraph.includeMetadata, false);
  assert.equal(onlyParagraph.content.length, 1);
  assert.equal(onlyParagraph.content[0]._markdown, 'Body copy with link');

  const searched = applyFilters(IR, { searchQuery: 'Save' });
  assert.equal(searched.content.length, 1);
  assert.equal(searched.content[0].tag, 'button');
});

test('token estimator and serializer compute stats and reduction percentage', () => {
  assert.equal(estimateTokens(''), 0);
  assert.ok(estimateTokens('Hello world from WebSift') > 0);

  const res = serializeDocument(IR, OUTPUT_FORMATS.MARKDOWN);
  assert.ok(res.text.includes('Body copy with [link](https://example.com/a)'));
  assert.ok(res.stats.estimatedTokens > 0);
  assert.ok(res.stats.reductionPercent > 50);

  const stats = computeStats('short output', IR);
  assert.equal(stats.words, 2);
  assert.equal(stats.characters, 12);
});
