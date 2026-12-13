import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { extractDocument } from '../../src/content/extractor.js';
import { normalizeDocument, sanitizeText, sanitizeUrl } from '../../src/core/normalizer.js';

test('sanitizeUrl strips tracking params, masks auth params, strips data URIs, and preserves relative paths', () => {
  assert.equal(sanitizeUrl('/products?utm_source=nav'), '/products');
  assert.equal(sanitizeUrl('/'), '/');
  assert.equal(
    sanitizeUrl('https://example.com/page?utm_source=x&fbclid=123&id=42'),
    'https://example.com/page?id=42'
  );
  assert.equal(
    sanitizeUrl('https://example.com/cb?token=secret123&page=2#access_token=abc'),
    'https://example.com/cb?token=REDACTED&page=2#REDACTED'
  );
  assert.equal(sanitizeUrl('data:image/png;base64,AAAA'), '');
  assert.equal(
    sanitizeUrl('https://example.com/' + 'a'.repeat(300), {
      stripDataUris: true,
      stripTrackingParams: true,
      stripAuthParams: true,
      maxUrlLength: 40
    }).length,
    40
  );
});

test('sanitizeText masks JWTs, Bearer tokens, API keys, and personal account emails', () => {
  const raw =
    'Auth: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig12345678 and ghp_1234567890abcdefghij1234';
  const cleaned = sanitizeText(raw);
  assert.equal(cleaned.includes('eyJhbGciOi'), false);
  assert.equal(cleaned.includes('ghp_12345'), false);
  assert.ok(cleaned.includes('[REDACTED]'));

  const account = sanitizeText('Google Account: Jane Doe (jane.doe@gmail.com)');
  assert.equal(account.includes('jane.doe@gmail.com'), false);
  assert.equal(account.includes('Jane Doe'), false);
  assert.equal(account, 'Google Account: [REDACTED]');

  const unredacted = sanitizeText('Contact: jane.doe@gmail.com', { redactEmails: false });
  assert.equal(unredacted, 'Contact: jane.doe@gmail.com');
});

test('normalizeDocument redacts extracted SPA secrets and deduplicates consecutive identical nodes', () => {
  const html = fs.readFileSync(path.resolve('tests/fixtures/sensitive-spa.html'), 'utf8');
  const doc = new JSDOM(html, { url: 'https://app.example.com/settings' }).window.document;
  const rawIr = extractDocument(doc);
  const normalized = normalizeDocument(rawIr);

  const json = JSON.stringify(normalized);
  assert.equal(json.includes('sk_live_'), false);
  assert.equal(json.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.equal(json.includes('supersecret'), false);
  assert.ok(json.includes('token=REDACTED'));

  const dupIr = {
    version: '1.0',
    mode: 'smart',
    page: { title: 'Dup', url: 'https://example.com' },
    content: [
      { tag: 'div', text: '' },
      { tag: 'p', text: 'Same' },
      { tag: 'p', text: 'Same' }
    ]
  };
  const preserved = normalizeDocument(dupIr);
  assert.equal(preserved.content.length, 2);
  assert.equal(preserved.content[0].text, 'Same');
  assert.equal(preserved.content[1].text, 'Same');
});
