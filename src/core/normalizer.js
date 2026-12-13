import {
  ACCOUNT_BADGE_PATTERN,
  AUTH_QUERY_PARAMS,
  DEFAULT_SETTINGS,
  EMAIL_PATTERN,
  SECRET_PATTERNS,
  SIGNED_IN_USER_PATTERN,
  TRACKING_QUERY_PARAMS
} from './constants.js';

const RELATIVE_BASE = 'https://websift.local';

/**
 * Sanitize an absolute or relative URL by stripping data URIs, tracking parameters,
 * auth tokens, and excessive length according to hygiene settings.
 * @param {string} rawUrl
 * @param {object} [hygiene]
 * @returns {string}
 */
export function sanitizeUrl(rawUrl, hygiene = DEFAULT_SETTINGS.hygiene) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (/^data:/i.test(trimmed)) {
    return hygiene.stripDataUris ? '' : trimmed;
  }

  if (/^mailto:/i.test(trimmed)) {
    return hygiene.redactEmails ? trimmed.replace(EMAIL_PATTERN, '[REDACTED_EMAIL]') : trimmed;
  }

  const isRelative = !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  let parsed;
  try {
    parsed = isRelative ? new URL(trimmed, RELATIVE_BASE) : new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (!isRelative && parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return trimmed;
  }

  for (const key of Array.from(parsed.searchParams.keys())) {
    const lower = key.toLowerCase();
    if (hygiene.stripTrackingParams && TRACKING_QUERY_PARAMS.has(lower)) {
      parsed.searchParams.delete(key);
    } else if (hygiene.stripAuthParams && AUTH_QUERY_PARAMS.has(lower)) {
      parsed.searchParams.set(key, 'REDACTED');
    }
  }

  if (hygiene.stripAuthParams && parsed.hash) {
    const hashLower = parsed.hash.toLowerCase();
    if (hashLower.includes('access_token=') || hashLower.includes('id_token=')) {
      parsed.hash = '#REDACTED';
    }
  }

  let result;
  if (isRelative) {
    result = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } else {
    result = parsed.toString();
    // Preserve bare origin without forced trailing slash if original omitted it
    if (
      parsed.pathname === '/' &&
      !parsed.search &&
      !parsed.hash &&
      !/^https?:\/\/[^/]+\/$/.test(trimmed.split(/[?#]/)[0])
    ) {
      result = result.slice(0, -1);
    }
  }

  const maxLen = hygiene.maxUrlLength || 0;
  if (maxLen > 20 && result.length > maxLen) {
    result = `${result.slice(0, maxLen - 3)}...`;
  }
  return result;
}

/**
 * Clean invisible Unicode artifacts and optionally redact embedded secrets.
 * @param {string} text
 * @param {object} [hygiene]
 * @param {boolean} [preserveNewlines]
 * @returns {string}
 */
export function sanitizeText(text, hygiene = DEFAULT_SETTINGS.hygiene, preserveNewlines = false) {
  if (text == null || typeof text !== 'string') return '';
  let cleaned = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');

  if (!preserveNewlines) {
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
  } else {
    cleaned = cleaned.trim();
  }

  if (hygiene.redactSecrets) {
    for (const { regex } of SECRET_PATTERNS) {
      cleaned = cleaned.replace(regex, '[REDACTED]');
    }
  }
  if (hygiene.redactEmails) {
    cleaned = cleaned.replace(EMAIL_PATTERN, '[REDACTED_EMAIL]');
    cleaned = cleaned.replace(ACCOUNT_BADGE_PATTERN, '$1[REDACTED]');
    cleaned = cleaned.replace(SIGNED_IN_USER_PATTERN, '$1 [REDACTED]');
  }
  return cleaned;
}

function sanitizeMarkdownLinks(md, hygiene) {
  if (!md) return '';
  return md.replace(/(!?\[[^\]]*\])\(([^)]+)\)/g, (_full, prefix, url) => {
    const clean = sanitizeUrl(url, hygiene);
    if (!clean) {
      return prefix.startsWith('!') ? '' : prefix.slice(1, -1);
    }
    return `${prefix}(${clean})`;
  });
}

function normalizeTreeNode(node, hygiene) {
  if (!node || typeof node !== 'object') return null;

  const isCode = node.tag === 'pre' || node.role === 'code-editor';
  const preserveNewlines = isCode || node.tag === 'p' || node.tag === 'div' || node.tag === 'blockquote';
  const next = { ...node };

  if (typeof next.text === 'string') {
    next.text = sanitizeText(next.text, hygiene, isCode);
  }
  if (typeof next._markdown === 'string') {
    next._markdown = sanitizeText(
      sanitizeMarkdownLinks(next._markdown, hygiene),
      hygiene,
      preserveNewlines
    );
  }
  if (typeof next.href === 'string') {
    const cleanHref = sanitizeUrl(next.href, hygiene);
    if (cleanHref) {
      next.href = cleanHref;
    } else {
      delete next.href;
    }
  }
  if (typeof next.src === 'string') {
    next.src = sanitizeUrl(next.src, hygiene);
  }
  if (typeof next.caption === 'string') {
    next.caption = sanitizeText(next.caption, hygiene);
  }
  if (typeof next.value === 'string') {
    next.value = next._sensitive ? (next.value ? '[REDACTED]' : '') : sanitizeText(next.value, hygiene);
  }

  if (Array.isArray(next.children)) {
    const normalizedChildren = [];
    for (const child of next.children) {
      const cleanChild = normalizeTreeNode(child, hygiene);
      if (!cleanChild) continue;
      normalizedChildren.push(cleanChild);
    }

    if (normalizedChildren.length === 0 && !next.text && next.tag !== 'img' && next.tag !== 'iframe') {
      return null;
    }
    if (normalizedChildren.length > 0) {
      next.children = normalizedChildren;
    } else {
      delete next.children;
    }
  }

  if (next.tag === 'img') {
    if (!next.src && next.alt == null && !next.caption) return null;
    return next;
  }

  if (
    next.tag === 'iframe' ||
    next.tag === 'input' ||
    next.tag === 'select' ||
    next.tag === 'textarea' ||
    next.tag === 'hr'
  ) {
    return next;
  }

  const hasChildren = Array.isArray(next.children) && next.children.length > 0;
  if (!hasChildren && !next.text) {
    return null;
  }

  return next;
}

/**
 * Normalize an extracted Semantic Tree IR document: sanitize text/URLs, redact secrets,
 * and deduplicate adjacent identical sibling nodes.
 * @param {object} docIr
 * @param {object} [hygieneOverride]
 * @returns {object}
 */
export function normalizeDocument(docIr, hygieneOverride = {}) {
  const hygiene = {
    ...DEFAULT_SETTINGS.hygiene,
    ...hygieneOverride
  };

  const page = {
    ...(docIr.page || {}),
    title: sanitizeText(docIr.page?.title || '', hygiene),
    language: docIr.page?.language || '',
    url: sanitizeUrl(docIr.page?.url || '', hygiene),
    canonicalUrl: sanitizeUrl(docIr.page?.canonicalUrl || '', hygiene),
    description: sanitizeText(docIr.page?.description || '', hygiene)
  };

  const normalizedContent = [];

  for (const node of docIr.content || []) {
    const clean = normalizeTreeNode(node, hygiene);
    if (!clean) continue;
    normalizedContent.push(clean);
  }

  return {
    ...docIr,
    page,
    content: normalizedContent
  };
}
