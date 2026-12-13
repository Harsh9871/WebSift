import { OUTPUT_FORMATS } from './constants.js';
import { applyFilters } from './filters.js';
import { computeStats } from './token-estimator.js';
import { formatJson } from '../formatters/json.js';
import { formatMarkdown } from '../formatters/markdown.js';
import { formatPlainText } from '../formatters/plaintext.js';

const FORMATTERS = {
  [OUTPUT_FORMATS.MARKDOWN]: formatMarkdown,
  [OUTPUT_FORMATS.JSON]: formatJson,
  [OUTPUT_FORMATS.PLAINTEXT]: formatPlainText
};

/**
 * Filter, serialize, and compute token/reduction statistics for a Semantic IR document.
 * @param {object} docIr
 * @param {string} [format]
 * @param {object} [filterOptions]
 * @returns {{ text: string, format: string, stats: object, filteredIr: object }}
 */
export function serializeDocument(docIr, format = OUTPUT_FORMATS.MARKDOWN, filterOptions = {}) {
  const resolvedFormat = FORMATTERS[format] ? format : OUTPUT_FORMATS.MARKDOWN;
  const filteredIr = applyFilters(docIr, filterOptions);
  const text = FORMATTERS[resolvedFormat](filteredIr);
  const stats = computeStats(text, filteredIr);

  return {
    text,
    format: resolvedFormat,
    stats,
    filteredIr
  };
}
