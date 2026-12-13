import { BLOCK_CATEGORIES, DEFAULT_SETTINGS } from './constants.js';

function stripMarkdownSyntax(md, opts) {
  if (!md) return '';
  let result = md;
  if (opts.stripImages) {
    result = result.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  }
  if (opts.stripLinks) {
    result = result.replace(/(?<!!)\[([^\]]+)\]\([^)]+\)/g, '$1');
  }
  return result;
}

function nodeMatchesQuery(node, queryLower) {
  if (!queryLower) return true;
  return JSON.stringify(node).toLowerCase().includes(queryLower);
}

function filterTreeNode(node, filters, queryLower) {
  if (!node || typeof node !== 'object') return null;

  if (!filters.includeNavigation && (node.tag === 'nav' || node._category === BLOCK_CATEGORIES.NAVIGATION)) {
    return null;
  }
  if (!filters.includeImages && node.tag === 'img') {
    return null;
  }
  if (!filters.includeButtons && node.tag === 'button') {
    return null;
  }
  if (
    !filters.includeForms &&
    (node.tag === 'form' ||
      node.tag === 'input' ||
      node.tag === 'select' ||
      node.tag === 'textarea' ||
      node.tag === 'label')
  ) {
    return null;
  }

  const stripLinks = !filters.includeLinks;
  const stripImages = !filters.includeImages;

  let next = { ...node };

  if (stripLinks && next.tag === 'a') {
    next = { tag: 'text', text: next.text || '' };
  }

  if ((stripLinks || stripImages) && typeof next._markdown === 'string') {
    next._markdown = stripMarkdownSyntax(next._markdown, { stripLinks, stripImages });
  }

  if (Array.isArray(next.children)) {
    const filteredChildren = next.children
      .map((child) => filterTreeNode(child, filters, queryLower))
      .filter(Boolean);

    if (filteredChildren.length === 0) {
      if (!next.text || queryLower) return null;
      delete next.children;
    } else {
      next.children = filteredChildren;
    }
  } else if (queryLower && !nodeMatchesQuery(next, queryLower)) {
    return null;
  }

  return next;
}

function filterLayoutItem(item, filters, queryLower) {
  if (!item || typeof item !== 'object') return null;

  if (!filters.includeNavigation && item.type === 'navigation') return null;
  if (!filters.includeImages && item.type === 'image') return null;
  if (!filters.includeButtons && item.type === 'button') return null;
  if (!filters.includeForms && (item.type === 'form' || item.type === 'input')) return null;

  let next = { ...item };

  if (!filters.includeLinks) {
    if (next.links) delete next.links;
    if (next.type === 'link' && next.href) {
      const { href, ...rest } = next;
      next = rest;
    }
  }

  if (
    Array.isArray(next.items) &&
    (next.type === 'section' ||
      next.type === 'article' ||
      next.type === 'sidebar' ||
      next.type === 'modal' ||
      next.type === 'card_list' ||
      next.type === 'card')
  ) {
    const filtered = next.items.map((sub) => filterLayoutItem(sub, filters, queryLower)).filter(Boolean);
    if (filtered.length === 0 && !next.heading) return null;
    next.items = filtered;
  } else if (Array.isArray(next.content)) {
    const filtered = next.content.map((sub) => filterLayoutItem(sub, filters, queryLower)).filter(Boolean);
    if (filtered.length === 0 && !next.summary) return null;
    next.content = filtered;
  } else if (queryLower && !nodeMatchesQuery(next, queryLower)) {
    return null;
  }

  return next;
}

/**
 * Apply UI/user filter options to a normalized IR or Smart Layout document
 * without mutating the source document or re-querying the DOM.
 * @param {object} docIr
 * @param {object} [filterOverrides]
 * @returns {object}
 */
export function applyFilters(docIr, filterOverrides = {}) {
  const filters = {
    ...DEFAULT_SETTINGS.filters,
    ...filterOverrides
  };

  const queryLower = (filters.searchQuery || '').trim().toLowerCase();

  if (Array.isArray(docIr?.layout)) {
    const layout = docIr.layout
      .map((item) => filterLayoutItem(item, filters, queryLower))
      .filter(Boolean);

    return {
      ...docIr,
      includeMetadata: filters.includeMetadata !== false,
      compactJson: Boolean(filters.compactJson),
      layout
    };
  }

  const content = (docIr?.content || [])
    .map((node) => filterTreeNode(node, filters, queryLower))
    .filter(Boolean);

  return {
    ...docIr,
    includeMetadata: filters.includeMetadata !== false,
    compactJson: Boolean(filters.compactJson),
    content
  };
}
