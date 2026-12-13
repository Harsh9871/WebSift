import {
  BOILERPLATE_HINT_REGEX,
  SKIPPED_TAGS,
  SR_ONLY_CLASS_REGEX
} from '../core/constants.js';

/**
 * Determine whether the current environment performs CSS box layout.
 * In headless DOM environments (like jsdom), all rects are 0x0.
 * @param {Document} doc
 * @returns {boolean}
 */
export function hasLayoutEngine(doc) {
  const root = doc?.body || doc?.documentElement;
  if (!root || typeof root.getBoundingClientRect !== 'function') return false;
  const rect = root.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

/**
 * Check if an element uses standard screen-reader-only visual hiding.
 * @param {Element} el
 * @returns {boolean}
 */
export function isScreenReaderOnly(el) {
  const cls = typeof el.className === 'string' ? el.className : el.getAttribute?.('class') || '';
  return SR_ONLY_CLASS_REGEX.test(cls);
}

/**
 * Check whether an element represents an interactive control that should not
 * be dropped solely due to opacity: 0 styling (e.g., custom checkboxes).
 * @param {Element} el
 * @returns {boolean}
 */
function isInteractiveTag(el) {
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A';
}

/**
 * Check whether an element is likely cookie/ad/share boilerplate.
 * @param {Element} el
 * @returns {boolean}
 */
export function isBoilerplateElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const id = el.id || '';
  const cls = typeof el.className === 'string' ? el.className : '';
  const signature = `${id} ${cls}`.trim();
  if (!signature) return false;
  return BOILERPLATE_HINT_REGEX.test(signature);
}

/**
 * Determine if an element is visible and worth traversing.
 * @param {Element} el
 * @param {{ layoutAvailable?: boolean, skipBoilerplate?: boolean, allowSrOnly?: boolean }} [options]
 * @returns {boolean}
 */
export function isElementVisible(el, options = {}) {
  if (!el || el.nodeType !== 1) return false;

  const tag = (el.tagName || '').toUpperCase();
  if (SKIPPED_TAGS.has(tag)) return false;

  if (el.hasAttribute('data-websift-ui')) return false;
  if (el.hasAttribute('hidden')) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;

  if (tag === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'hidden') {
    return false;
  }

  if (options.skipBoilerplate && isBoilerplateElement(el)) {
    return false;
  }

  const win = el.ownerDocument?.defaultView;
  if (win && typeof win.getComputedStyle === 'function') {
    const style = win.getComputedStyle(el);
    if (style) {
      if (style.display === 'none') return false;
      if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      if (style.opacity === '0' && !isInteractiveTag(el)) return false;
    }
  }

  if (options.layoutAvailable && !options.allowSrOnly && !isScreenReaderOnly(el)) {
    const rect = el.getBoundingClientRect();
    const hasClientRects = el.getClientRects ? el.getClientRects().length > 0 : true;
    // Allow inline wrappers (e.g., display: contents) that have no box of their own
    const display = win?.getComputedStyle?.(el)?.display;
    if (display !== 'contents' && (!hasClientRects || (rect.width === 0 && rect.height === 0))) {
      // Images with alt text or form elements might still be meaningful if not display:none,
      // but 0x0 images are usually tracking pixels.
      if (tag === 'IMG' || rect.width === 0 && rect.height === 0 && el.children.length === 0) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Determine whether an element intersects the current browser viewport.
 * @param {Element} el
 * @returns {boolean}
 */
export function isElementInViewport(el) {
  if (!el || el.nodeType !== 1) return false;
  const win = el.ownerDocument?.defaultView;
  if (!win || typeof el.getBoundingClientRect !== 'function') return true;
  const vw = win.innerWidth || el.ownerDocument.documentElement?.clientWidth || 0;
  const vh = win.innerHeight || el.ownerDocument.documentElement?.clientHeight || 0;
  if (vw === 0 || vh === 0) return true;

  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    const display = win.getComputedStyle?.(el)?.display;
    if (display === 'contents') return true;
    return el.children.length > 0;
  }

  return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
}

/**
 * Extract an accessible name for an element (used for icon-only buttons/links/SVGs).
 * @param {Element} el
 * @param {Document} doc
 * @returns {string}
 */
export function getAccessibleLabel(el, doc) {
  if (!el || el.nodeType !== 1) return '';

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy && doc) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent?.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
  }

  const title = el.getAttribute('title');
  if (title && title.trim()) return title.trim();

  const tag = (el.tagName || '').toUpperCase();

  if (tag === 'IMG') {
    const alt = el.getAttribute('alt');
    if (alt && alt.trim()) return alt.trim();
  }

  if (tag === 'SVG') {
    const svgTitle = el.querySelector('title')?.textContent?.trim();
    if (svgTitle) return svgTitle;
  }

  return '';
}
