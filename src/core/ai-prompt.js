import { OUTPUT_FORMATS } from './constants.js';

/**
 * Wrap extracted Markdown, JSON, or Plain Text inside a clean, ready-to-paste
 * AI agent prompt envelope—eliminating the need to upload screenshots.
 * @param {string} content
 * @param {{
 *   format?: string,
 *   docIr?: object,
 *   instruction?: string,
 *   viewportOnly?: boolean
 * }} [options]
 * @returns {string}
 */
export function wrapAsAiPrompt(content, options = {}) {
  const format = options.format || OUTPUT_FORMATS.MARKDOWN;
  const docIr = options.docIr || {};
  const meta = docIr.metadata || docIr.page || {};
  const instruction = (options.instruction || '').trim();

  const headerText = instruction
    ? instruction
    : 'Use the following extracted webpage context instead of a screenshot to help with my request.';

  const contextTags = [
    docIr.mode ? `mode: ${docIr.mode}` : '',
    options.viewportOnly ? 'scope: visible viewport' : '',
    meta.viewport ? `viewport: ${meta.viewport}` : ''
  ]
    .filter(Boolean)
    .join(' | ');

  const metaLines = [];
  if (meta.title) metaLines.push(`Page: ${meta.title}`);
  if (meta.url) metaLines.push(`URL: ${meta.url}`);
  if (contextTags) metaLines.push(`Context: ${contextTags}`);

  const fenceLang = format === OUTPUT_FORMATS.JSON ? 'json' : format === OUTPUT_FORMATS.MARKDOWN ? 'markdown' : 'text';
  const maxRun = (content.match(/`{3,}/g) || []).reduce((m, s) => Math.max(m, s.length), 2);
  const fence = '`'.repeat(maxRun + 1);

  return [
    headerText,
    metaLines.length > 0 ? metaLines.join('\n') : '',
    `${fence}${fenceLang}\n${content}\n${fence}`
  ]
    .filter(Boolean)
    .join('\n\n');
}
