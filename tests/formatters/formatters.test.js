import test from 'node:test';
import assert from 'node:assert/strict';
import { formatJson } from '../../src/formatters/json.js';
import { formatMarkdown } from '../../src/formatters/markdown.js';
import { formatPlainText } from '../../src/formatters/plaintext.js';

const SAMPLE_IR = {
  version: '1.0',
  mode: 'smart',
  includeMetadata: true,
  page: {
    title: 'System Guide',
    language: 'en',
    url: 'https://example.com/guide'
  },
  content: [
    { tag: 'h1', text: 'Overview' },
    {
      tag: 'p',
      text: 'Visit docs for more.',
      _markdown: 'Visit [docs](https://example.com/docs) for more.',
      children: [
        { tag: 'text', text: 'Visit' },
        { tag: 'a', text: 'docs', href: 'https://example.com/docs' }
      ]
    },
    {
      tag: 'ul',
      children: [
        {
          tag: 'li',
          children: [
            { tag: 'text', text: 'Step one' },
            {
              tag: 'ul',
              children: [{ tag: 'li', text: 'Sub detail' }]
            }
          ]
        }
      ]
    },
    {
      tag: 'table',
      children: [
        {
          tag: 'thead',
          children: [
            {
              tag: 'tr',
              children: [
                { tag: 'th', text: 'Region' },
                { tag: 'th', text: 'Instances | Cap' }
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
                { tag: 'td', text: 'us-east' },
                { tag: 'td', text: '4' }
              ]
            }
          ]
        }
      ]
    },
    {
      tag: 'pre',
      text: '```js\nconsole.log(1);\n```',
      _language: 'md'
    }
  ]
};

test('formatMarkdown escapes table pipes, renders nested lists, and adjusts code fence length', () => {
  const md = formatMarkdown(SAMPLE_IR);

  assert.ok(md.startsWith('# System Guide'));
  assert.ok(md.includes('# Overview'));
  assert.ok(md.includes('- Step one\n  - Sub detail'));
  assert.ok(md.includes('| Region | Instances \\| Cap |'));
  assert.ok(md.includes('**Code**\n````md\n```js\nconsole.log(1);\n```\n````'));
});

test('formatJson emits hierarchical page + content JSON without internal fields', () => {
  const parsed = JSON.parse(formatJson(SAMPLE_IR));
  assert.deepEqual(parsed.page, {
    title: 'System Guide',
    language: 'en',
    url: 'https://example.com/guide'
  });
  assert.equal(parsed.content[1].tag, 'p');
  assert.equal(parsed.content[1]._markdown, undefined);
  assert.equal(parsed.content[1].children[1].href, 'https://example.com/docs');
});

test('formatPlainText produces minimal formatting without markdown syntax', () => {
  const txt = formatPlainText(SAMPLE_IR);
  assert.ok(txt.includes('Title: System Guide'));
  assert.ok(txt.includes('Visit docs for more.'));
  assert.ok(txt.includes('Region | Instances | Cap'));
  assert.equal(txt.includes('https://example.com/docs'), false);
});
