import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getAccessibleLabel, isElementVisible } from '../../src/content/visibility.js';

test('visibility skips scripts, hidden attributes, display:none, and aria-hidden', () => {
  const dom = new JSDOM(`
    <div>
      <p id="vis">Visible</p>
      <p id="disp" style="display: none">Hidden CSS</p>
      <p id="invis" style="visibility: hidden">Hidden Vis</p>
      <p id="attr" hidden>Hidden Attr</p>
      <p id="aria" aria-hidden="true">Aria Hidden</p>
      <input id="hid" type="hidden" value="secret" />
      <div id="ui" data-websift-ui="true">Extension overlay</div>
      <div id="cookie" class="cookie-banner">Accept cookies</div>
      <script id="scr">const x = 1;</script>
    </div>
  `);
  const doc = dom.window.document;

  assert.equal(isElementVisible(doc.getElementById('vis')), true);
  assert.equal(isElementVisible(doc.getElementById('disp')), false);
  assert.equal(isElementVisible(doc.getElementById('invis')), false);
  assert.equal(isElementVisible(doc.getElementById('attr')), false);
  assert.equal(isElementVisible(doc.getElementById('aria')), false);
  assert.equal(isElementVisible(doc.getElementById('hid')), false);
  assert.equal(isElementVisible(doc.getElementById('ui')), false);
  assert.equal(isElementVisible(doc.getElementById('scr')), false);
  assert.equal(isElementVisible(doc.getElementById('cookie'), { skipBoilerplate: true }), false);
  assert.equal(isElementVisible(doc.getElementById('cookie'), { skipBoilerplate: false }), true);
});

test('getAccessibleLabel resolves aria-label, aria-labelledby, title, img alt, and svg title', () => {
  const dom = new JSDOM(`
    <div>
      <span id="lbl">Export Report</span>
      <button id="b1" aria-label="Close modal"></button>
      <button id="b2" aria-labelledby="lbl"></button>
      <button id="b3" title="Help docs"></button>
      <img id="img1" alt="System architecture" />
      <svg id="svg1"><title>Status indicator</title></svg>
    </div>
  `);
  const doc = dom.window.document;

  assert.equal(getAccessibleLabel(doc.getElementById('b1'), doc), 'Close modal');
  assert.equal(getAccessibleLabel(doc.getElementById('b2'), doc), 'Export Report');
  assert.equal(getAccessibleLabel(doc.getElementById('b3'), doc), 'Help docs');
  assert.equal(getAccessibleLabel(doc.getElementById('img1'), doc), 'System architecture');
  assert.equal(getAccessibleLabel(doc.getElementById('svg1'), doc), 'Status indicator');
});
