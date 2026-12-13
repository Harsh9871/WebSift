/**
 * Lightweight token, word, character, and HTML-reduction estimator.
 * Note: Token counts are model-agnostic approximations.
 */

const LEAF_COUNT_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'a', 'img', 'li', 'pre', 'blockquote',
  'input', 'select', 'textarea', 'button', 'footer', 'tab'
]);

/**
 * Count meaningful semantic nodes in a Semantic Tree IR content array.
 * @param {object[]} nodes
 * @returns {number}
 */
export function countSemanticNodes(nodes) {
  let count = 0;
  for (const node of nodes || []) {
    if (!node || typeof node !== 'object') continue;
    if (node.tag === 'table') {
      count += 1;
      continue;
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      if (node.tag === 'li' || node.tag === 'p' || /^h[1-6]$/.test(node.tag)) {
        count += 1;
      } else {
        count += countSemanticNodes(node.children);
      }
    } else if (LEAF_COUNT_TAGS.has(node.tag) || node.text) {
      count += 1;
    }
  }
  return count;
}

function countSmartLayoutNodes(layout) {
  let count = 0;
  for (const item of layout || []) {
    if (!item || typeof item !== 'object') continue;
    if (
      Array.isArray(item.items) &&
      (item.type === 'section' ||
        item.type === 'article' ||
        item.type === 'sidebar' ||
        item.type === 'modal' ||
        item.type === 'card_list' ||
        item.type === 'card')
    ) {
      count += countSmartLayoutNodes(item.items);
    } else if (Array.isArray(item.content)) {
      count += countSmartLayoutNodes(item.content);
    } else {
      count += 1;
    }
  }
  return count;
}

/**
 * Estimate token count for an arbitrary string using a BPE-aware heuristic.
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;

  const symbolMatches = trimmed.match(/[{}\[\]()<>=/:;,."'\\`~@#$%^&*+\-|]/g);
  const symbolCount = symbolMatches ? symbolMatches.length : 0;
  const baseEstimate = trimmed.length / 4;
  const symbolAdjustment = symbolCount * 0.25;

  return Math.max(1, Math.ceil(baseEstimate + symbolAdjustment * 0.4));
}

/**
 * Compute presentation stats comparing formatted output against raw HTML.
 * @param {string} outputText
 * @param {object} docIr
 * @returns {{
 *   characters: number,
 *   words: number,
 *   estimatedTokens: number,
 *   elementCount: number,
 *   rawHtmlBytes: number,
 *   rawEstimatedTokens: number,
 *   reductionPercent: number
 * }}
 */
export function computeStats(outputText, docIr) {
  const text = outputText || '';
  const characters = text.length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const estimatedTokens = estimateTokens(text);
  const elementCount = Array.isArray(docIr?.layout)
    ? countSmartLayoutNodes(docIr.layout)
    : countSemanticNodes(docIr?.content);

  const metaSource = docIr?.metadata || docIr?.page || {};
  const rawHtmlBytes = metaSource.rawHtmlBytes || 0;
  const rawEstimatedTokens = metaSource.rawEstimatedTokens || 0;

  let reductionPercent = 0;
  if (rawEstimatedTokens > 0) {
    const ratio = (rawEstimatedTokens - estimatedTokens) / rawEstimatedTokens;
    reductionPercent = Math.max(0, Math.min(99.9, Math.round(ratio * 1000) / 10));
  } else if (rawHtmlBytes > 0) {
    const ratio = (rawHtmlBytes - characters) / rawHtmlBytes;
    reductionPercent = Math.max(0, Math.min(99.9, Math.round(ratio * 1000) / 10));
  }

  return {
    characters,
    words,
    estimatedTokens,
    elementCount,
    rawHtmlBytes,
    rawEstimatedTokens,
    reductionPercent
  };
}
