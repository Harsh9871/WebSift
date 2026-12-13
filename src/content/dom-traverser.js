/**
 * DOM traversal helpers supporting Light DOM, open Shadow DOM, slots,
 * same-origin iframes, and detection of lazy-loaded or virtualized content.
 */

/**
 * Return child nodes of an element, transparently piercing open Shadow DOM,
 * assigned <slot> nodes, and same-origin <iframe> documents.
 * @param {Node} node
 * @param {{ traverseShadowDom?: boolean, traverseSameOriginIframes?: boolean, warnings?: Set<string> }} [options]
 * @returns {Node[]}
 */
export function getEffectiveChildNodes(node, options = {}) {
  if (!node) return [];

  if (node.nodeType === 1) {
    const el = /** @type {Element} */ (node);

    // <slot> elements distribute assigned light-DOM nodes if present
    if (el.tagName === 'SLOT' && typeof el.assignedNodes === 'function') {
      const assigned = el.assignedNodes({ flatten: true });
      if (assigned.length > 0) return assigned;
    }

    // Same-origin iframe contentDocument traversal
    if (el.tagName === 'IFRAME' && options.traverseSameOriginIframes !== false) {
      try {
        const frameDoc = /** @type {HTMLIFrameElement} */ (el).contentDocument;
        if (frameDoc && frameDoc.body) {
          return Array.from(frameDoc.body.childNodes);
        }
      } catch {
        options.warnings?.add(
          'Cross-origin iframe content could not be read due to browser same-origin isolation.'
        );
        return [];
      }
    }

    // Open Shadow DOM piercing (prefer shadowRoot children when present)
    if (options.traverseShadowDom !== false && el.shadowRoot) {
      return Array.from(el.shadowRoot.childNodes);
    }
  }

  return node.childNodes ? Array.from(node.childNodes) : [];
}

/**
 * Inspect a DOM root for signals that content may be lazy-loaded, virtualized,
 * or blocked behind cross-origin iframes.
 * @param {Element} root
 * @param {{ layoutAvailable?: boolean }} [options]
 * @returns {string[]}
 */
export function detectDynamicContentWarnings(root, options = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const warnings = [];

  // 1. Virtualized ARIA grids / lists
  const virtualizedContainers = root.querySelectorAll('[aria-rowcount], [aria-setsize]');
  let virtualizedFound = false;
  for (const container of virtualizedContainers) {
    const declaredRows = Number.parseInt(container.getAttribute('aria-rowcount') || '', 10);
    if (Number.isFinite(declaredRows) && declaredRows > 0) {
      const renderedRows = container.querySelectorAll('[role="row"], tr').length;
      if (renderedRows > 0 && declaredRows > renderedRows + 2) {
        virtualizedFound = true;
        break;
      }
    }
    const declaredSize = Number.parseInt(container.getAttribute('aria-setsize') || '', 10);
    if (Number.isFinite(declaredSize) && declaredSize > 0) {
      const renderedItems = container.querySelectorAll('[role="listitem"], [role="option"], [role="treeitem"]').length;
      if (renderedItems > 0 && declaredSize > renderedItems + 2) {
        virtualizedFound = true;
        break;
      }
    }
  }
  if (virtualizedFound) {
    warnings.push(
      'Virtualized list/table detected: offscreen rows may not be mounted in the DOM yet.'
    );
  }

  // 2. Unloaded lazy images
  const lazyImages = root.querySelectorAll('img[loading="lazy"], img[data-src]');
  let unloadedImages = 0;
  for (const img of lazyImages) {
    const src = img.getAttribute('src') || '';
    const hasDeferredSrc = Boolean(img.getAttribute('data-src')) && (!src || src.startsWith('data:'));
    const notLoadedInBrowser =
      options.layoutAvailable && img.getAttribute('loading') === 'lazy' && (!img.complete || img.naturalWidth === 0);
    if (hasDeferredSrc || notLoadedInBrowser) {
      unloadedImages++;
    }
  }
  if (unloadedImages > 0) {
    warnings.push(
      `${unloadedImages} lazy-loaded image${unloadedImages === 1 ? '' : 's'} not yet loaded in the viewport.`
    );
  }

  // 3. Cross-origin iframes
  const iframes = root.querySelectorAll('iframe');
  const pageOrigin = root.ownerDocument?.location?.origin;
  let blockedFrames = 0;
  for (const frame of iframes) {
    const src = frame.getAttribute('src')?.trim() || '';
    let isRemoteOrigin = false;
    if (src && pageOrigin && pageOrigin !== 'null') {
      try {
        const frameOrigin = new URL(src, root.ownerDocument.location.href).origin;
        if (frameOrigin !== 'null' && frameOrigin !== pageOrigin) {
          isRemoteOrigin = true;
        }
      } catch {
        // Ignore malformed src
      }
    }
    if (isRemoteOrigin) {
      blockedFrames++;
      continue;
    }
    try {
      const doc = frame.contentDocument;
      if (!doc) blockedFrames++;
    } catch {
      blockedFrames++;
    }
  }
  if (blockedFrames > 0) {
    warnings.push(
      `${blockedFrames} cross-origin iframe${blockedFrames === 1 ? '' : 's'} skipped due to browser security boundaries.`
    );
  }

  // 4. Busy / loading regions
  const busyRegions = root.querySelectorAll('[aria-busy="true"]');
  if (busyRegions.length > 0) {
    warnings.push(
      `${busyRegions.length} loading region${busyRegions.length === 1 ? '' : 's'} (aria-busy="true") may have incomplete content.`
    );
  }

  return warnings;
}
