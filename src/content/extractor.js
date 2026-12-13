import {
  BLOCK_CATEGORIES,
  DEFAULT_SETTINGS,
  EXTRACTION_MODES,
  IR_VERSION,
  SENSITIVE_AUTOCOMPLETE,
  SENSITIVE_FIELD_REGEX
} from '../core/constants.js';
import { estimateTokens } from '../core/token-estimator.js';
import { detectDynamicContentWarnings, getEffectiveChildNodes } from './dom-traverser.js';
import {
  detectContainerHint,
  extractRichEditorContent,
  isCodeTextarea,
  isElementActive,
  isRichCodeEditorRoot,
  isTabElement
} from './smart-signals.js';
import { getAccessibleLabel, hasLayoutEngine, isElementInViewport, isElementVisible } from './visibility.js';

const STRUCTURAL_CONTAINER_TAGS = new Set([
  'HEADER', 'NAV', 'MAIN', 'SECTION', 'ARTICLE', 'ASIDE', 'FOOTER', 'DIV', 'DIALOG', 'FIELDSET'
]);

const INLINE_WRAPPER_TAGS = new Set([
  'SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'MARK', 'SMALL', 'SUB', 'SUP',
  'ABBR', 'CITE', 'Q', 'TIME', 'KBD', 'SAMP', 'VAR', 'CODE', 'BR', 'WBR', 'LABEL'
]);

const CODE_GUTTER_SELECTOR =
  '.hljs-ln-numbers, .line-numbers-rows, .react-syntax-highlighter-line-number, [data-line-number]:empty, .gutter, .linenumber, button, [role="button"]';

const PUNCTUATION_ONLY_REGEX = /^[.,!?;:)\]]+$/;

function collapseWhitespace(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function resolveAbsoluteUrl(rawUrl, baseUrl) {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('#') || /^javascript:/i.test(trimmed)) return '';
  if (/^data:/i.test(trimmed)) return trimmed;
  try {
    return new URL(trimmed, baseUrl || 'https://localhost').href;
  } catch {
    return trimmed;
  }
}

function resolveLinkHref(rawHref, baseUrl) {
  if (!rawHref || typeof rawHref !== 'string') return null;
  const trimmed = rawHref.trim();
  if (
    !trimmed ||
    trimmed === '#' ||
    /^javascript:/i.test(trimmed) ||
    /^vbscript:/i.test(trimmed) ||
    /^data:/i.test(trimmed) ||
    /^about:blank$/i.test(trimmed)
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmed, baseUrl || 'https://localhost');
    if (
      resolved.protocol !== 'http:' &&
      resolved.protocol !== 'https:' &&
      resolved.protocol !== 'mailto:' &&
      resolved.protocol !== 'tel:'
    ) {
      return null;
    }
    return resolved.href;
  } catch {
    return null;
  }
}

/**
 * Lightweight language detection for <pre> blocks lacking explicit class hints.
 * @param {string} code
 * @param {string} explicitLang
 * @returns {string}
 */
function detectCodeLanguage(code, explicitLang) {
  if (explicitLang) return explicitLang.toLowerCase();
  if (!code) return '';
  if (/\binterface\s+\w+|\btype\s+\w+\s*=|:\s*(?:string|number|boolean|unknown)\b/.test(code)) {
    return 'typescript';
  }
  if (/\b(const|let|var|function|export|import)\b|=>|console\.log\(/.test(code)) return 'javascript';
  if (/^\s*(def|class|from|import)\s+\w+/m.test(code) && /:\s*$/m.test(code)) return 'python';
  if (/^\s*(?:#!\/bin\/(?:ba)?sh|\$\s+\w+|curl\s+-|npm\s+(?:run|install)|git\s+\w+)/m.test(code)) {
    return 'bash';
  }
  if (/^\s*[{[]/.test(code) && /"\w+"\s*:/.test(code)) {
    try {
      JSON.parse(code);
      return 'json';
    } catch {
      // Not valid JSON
    }
  }
  if (/^\s*<(?:!DOCTYPE|html|div|section|main|script)\b/i.test(code)) return 'html';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE)\b/i.test(code)) return 'sql';
  if (/[.#][\w-]+\s*\{[^}]*(?:display|color|margin|padding|font-size)\s*:/i.test(code)) return 'css';
  return '';
}

/**
 * Extract page-level metadata.
 * @param {Document} doc
 * @returns {object}
 */
export function extractMetadata(doc) {
  const getMeta = (selector) =>
    doc.querySelector(selector)?.getAttribute('content')?.trim() || '';

  const rawUrl = doc.location?.href || '';
  let url = rawUrl;
  // Normalize root trailing slash only if original URL has bare origin + '/'
  if (url && /^https?:\/\/[^/]+\/$/.test(url)) {
    url = url.slice(0, -1);
  }
  const canonicalRaw = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const rawHtml = doc.documentElement?.outerHTML || '';

  const win = doc.defaultView;
  const viewport =
    hasLayoutEngine(doc) && win?.innerWidth && win?.innerHeight
      ? `${win.innerWidth}x${win.innerHeight}`
      : '';

  return {
    title: getMeta('meta[property="og:title"]') || collapseWhitespace(doc.title || ''),
    language: doc.documentElement?.getAttribute('lang')?.trim() || '',
    url,
    canonicalUrl: canonicalRaw ? resolveAbsoluteUrl(canonicalRaw, rawUrl) : '',
    description:
      getMeta('meta[name="description"]') || getMeta('meta[property="og:description"]'),
    ...(viewport ? { viewport } : {}),
    extractedAt: new Date().toISOString(),
    rawHtmlBytes: rawHtml.length,
    rawEstimatedTokens: estimateTokens(rawHtml),
    warnings: []
  };
}

function findArticleRoot(doc, visOpts) {
  const body = doc.body || doc.documentElement;
  if (!body) return doc.documentElement;

  const semanticMain = doc.querySelector('main, [role="main"]') || doc.querySelector('article');
  if (semanticMain && isElementVisible(semanticMain, visOpts)) {
    if (collapseWhitespace(semanticMain.textContent || '').length >= 180) {
      return semanticMain;
    }
  }

  let bestEl = body;
  let bestScore = 0;
  for (const el of body.querySelectorAll('article, main, section, div')) {
    if (!isElementVisible(el, visOpts)) continue;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'NAV' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'ASIDE') continue;

    let pTextLen = 0;
    for (const p of el.querySelectorAll('p')) {
      pTextLen += collapseWhitespace(p.textContent || '').length;
    }
    const totalLen = collapseWhitespace(el.textContent || '').length;
    if (totalLen < 120) continue;

    let linkTextLen = 0;
    for (const a of el.querySelectorAll('a')) {
      linkTextLen += collapseWhitespace(a.textContent || '').length;
    }
    const linkDensity = totalLen > 0 ? linkTextLen / totalLen : 1;
    if (linkDensity > 0.6) continue;

    const bonus = tag === 'ARTICLE' ? 1.5 : tag === 'MAIN' ? 1.3 : 1;
    const score = (pTextLen + totalLen * 0.25) * (1 - linkDensity) * bonus;
    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }
  return bestEl;
}

/**
 * Extract inline text, markdown formatting (bold/italic/code/br/links), and
 * inline semantic children (<a>).
 * @param {Node} root
 * @param {object} ctx
 * @returns {{ text: string, markdown: string, inlineChildren: object[], hasLinks: boolean }}
 */
function extractInlineRun(root, ctx) {
  const plainParts = [];
  const mdParts = [];
  const inlineChildren = [];
  let textBuffer = '';
  let hasLinks = false;

  function flushTextBuffer(isFinal = false) {
    const clean = collapseWhitespace(textBuffer);
    textBuffer = '';
    if (!clean) return;
    if (isFinal && PUNCTUATION_ONLY_REGEX.test(clean) && inlineChildren.length > 0) {
      return;
    }
    inlineChildren.push({ tag: 'text', text: clean });
  }

  function wrapStyled(el, marker) {
    const sub = extractInlineRun(el, ctx);
    if (!sub.text) return;
    plainParts.push(sub.text);
    mdParts.push(`${marker}${sub.markdown}${marker}`);
    if (sub.hasLinks) {
      hasLinks = true;
      flushTextBuffer(true);
      inlineChildren.push(...sub.inlineChildren);
    } else {
      textBuffer += ` ${sub.text} `;
    }
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      const val = (node.nodeValue || '').replace(/[\r\n]+/g, ' ');
      if (!val) return;
      plainParts.push(val);
      mdParts.push(val);
      textBuffer += val;
      return;
    }
    if (node.nodeType !== 1) return;

    const el = /** @type {Element} */ (node);
    if (!isElementVisible(el, { ...ctx.visOpts, allowSrOnly: true })) return;

    const tag = (el.tagName || '').toUpperCase();

    if (tag === 'BR') {
      plainParts.push(' ');
      mdParts.push('\n\n');
      textBuffer += ' ';
      return;
    }

    if (tag === 'STRONG' || tag === 'B') {
      wrapStyled(el, '**');
      return;
    }

    if (tag === 'EM' || tag === 'I') {
      wrapStyled(el, '*');
      return;
    }

    if (tag === 'DEL' || tag === 'S') {
      wrapStyled(el, '~~');
      return;
    }

    if (tag === 'CODE' && el.closest('pre') === null) {
      const codeTxt = collapseWhitespace(el.textContent || '');
      if (codeTxt) {
        plainParts.push(codeTxt);
        mdParts.push(`\`${codeTxt.replace(/`/g, '\\`')}\``);
        textBuffer += ` ${codeTxt} `;
      }
      return;
    }

    if (tag === 'A') {
      const href = resolveLinkHref(el.getAttribute('href'), ctx.baseUrl);
      const sub = extractInlineRun(el, ctx);
      const anchorText = sub.text || getAccessibleLabel(el, ctx.doc);
      if (anchorText) {
        plainParts.push(anchorText);
        hasLinks = true;
        flushTextBuffer(true);
        const linkNode = {
          tag: 'a',
          text: anchorText,
          ...(href ? { href } : {}),
          _category: ctx.category
        };
        if (el.getAttribute('aria-current') === 'page') {
          linkNode._current = true;
        }
        inlineChildren.push(linkNode);
        mdParts.push(href ? `[${anchorText}](${href})` : anchorText);
      }
      return;
    }

    if (tag === 'IMG') {
      const alt = el.getAttribute('alt')?.trim() || '';
      const src = resolveAbsoluteUrl(el.getAttribute('src') || '', ctx.baseUrl);
      if (alt) {
        plainParts.push(alt);
        mdParts.push(src && !src.startsWith('data:') ? `![${alt}](${src})` : alt);
        textBuffer += ` ${alt} `;
      }
      return;
    }

    for (const child of getEffectiveChildNodes(el, ctx.traverseOpts)) {
      walk(child);
    }
  }

  for (const child of getEffectiveChildNodes(root, ctx.traverseOpts)) {
    walk(child);
  }

  flushTextBuffer(true);

  const normalizeMd = (str) =>
    str
      .replace(/[ \t\r\f\v]+/g, ' ')
      .replace(/ *\n+ */g, '\n\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/ ([.,!?;:])/g, '$1')
      .trim();

  const normalizePlain = (str) =>
    collapseWhitespace(str).replace(/ ([.,!?;:])/g, '$1');

  return {
    text: normalizePlain(plainParts.join('')),
    markdown: normalizeMd(mdParts.join('')),
    inlineChildren,
    hasLinks
  };
}

const LABEL_CHIP_TAGS = new Set(['SPAN', 'A', 'TIME', 'KBD', 'MARK', 'SMALL', 'ABBR']);

/**
 * Detect containers holding multiple discrete inline label/badge/link items with no
 * connecting prose text nodes (e.g., stats counters, tag chips, repo metadata).
 */
function isDiscreteLabelGroup(effectiveChildren) {
  const hasProseTextNode = effectiveChildren.some(
    (c) => c.nodeType === 3 && (c.nodeValue || '').trim().length > 0
  );
  if (hasProseTextNode) return false;
  const elChildren = effectiveChildren.filter((c) => c.nodeType === 1);
  if (elChildren.length < 2) return false;
  return elChildren.every((el) => LABEL_CHIP_TAGS.has((el.tagName || '').toUpperCase()));
}

function isPureInlineNode(node, ctx) {
  if (!node) return false;
  if (node.nodeType === 3) return true;
  if (node.nodeType !== 1) return false;
  const el = /** @type {Element} */ (node);
  if (isTabElement(el)) return false;
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'A') return true;
  if (!INLINE_WRAPPER_TAGS.has(tag)) return false;
  if (el.querySelector('input, select, textarea, button, ul, ol, table, pre, div, p, img')) {
    return false;
  }
  return true;
}

function isSensitiveField(field, label) {
  const type = (field.getAttribute('type') || '').toLowerCase();
  if (type === 'password' || type === 'hidden') return true;
  const autocomplete = (field.getAttribute('autocomplete') || '').toLowerCase().trim();
  if (autocomplete && SENSITIVE_AUTOCOMPLETE.has(autocomplete)) return true;
  const hint = [
    field.getAttribute('name') || '',
    field.getAttribute('id') || '',
    field.getAttribute('placeholder') || '',
    label || ''
  ].join(' ');
  return SENSITIVE_FIELD_REGEX.test(hint);
}

function resolveFieldLabel(field, doc) {
  const accessible = getAccessibleLabel(field, doc);
  if (accessible) return accessible;

  const id = field.getAttribute('id');
  if (id && doc) {
    try {
      const escapeFn = doc.defaultView?.CSS?.escape || globalThis.CSS?.escape;
      const escaped = typeof escapeFn === 'function' ? escapeFn(id) : id.replace(/(["\\])/g, '\\$1');
      const explicit = doc.querySelector(`label[for="${escaped}"]`);
      if (explicit) {
        const txt = collapseWhitespace(explicit.textContent || '');
        if (txt) return txt;
      }
    } catch {
      // Ignore invalid selector
    }
  }

  const wrappingLabel = field.closest('label');
  if (wrappingLabel) {
    const clone = wrappingLabel.cloneNode(true);
    for (const input of clone.querySelectorAll('input, select, textarea')) input.remove();
    const txt = collapseWhitespace(clone.textContent || '');
    if (txt) return txt;
  }

  return (
    field.getAttribute('placeholder')?.trim() ||
    field.getAttribute('name')?.trim() ||
    field.getAttribute('id')?.trim() ||
    ''
  );
}

function extractFormControlNode(field, ctx) {
  const tag = (field.tagName || '').toUpperCase();
  const placeholder = field.getAttribute('placeholder')?.trim() || '';
  const readonly = field.hasAttribute('readonly') || field.getAttribute('aria-readonly') === 'true';
  const disabled = field.hasAttribute('disabled') || field.getAttribute('aria-disabled') === 'true';

  if (tag === 'TEXTAREA' && isCodeTextarea(field)) {
    const ed = extractRichEditorContent(field, detectCodeLanguage);
    if (ed) {
      return {
        tag: 'textarea',
        role: 'code-editor',
        ...(ed.language ? { language: ed.language } : {}),
        value: ed.text,
        ...(placeholder ? { placeholder } : {}),
        ...(readonly ? { readonly: true } : {}),
        ...(disabled ? { disabled: true } : {}),
        _category: BLOCK_CATEGORIES.MAIN
      };
    }
  }

  const type =
    tag === 'SELECT'
      ? 'select'
      : tag === 'TEXTAREA'
        ? 'textarea'
        : (field.getAttribute('type') || 'text').toLowerCase();

  if (type === 'hidden') return null;
  if (type === 'submit' || type === 'button' || type === 'reset') {
    const btnText =
      field.getAttribute('value')?.trim() || getAccessibleLabel(field, ctx.doc) || type;
    return {
      tag: 'button',
      type,
      text: btnText,
      _category: BLOCK_CATEGORIES.INTERACTIVE
    };
  }

  const label = resolveFieldLabel(field, ctx.doc);
  const sensitive = isSensitiveField(field, label);

  let value = '';
  if (sensitive) {
    const raw = /** @type {HTMLInputElement} */ (field).value || field.getAttribute('value') || '';
    value = raw ? '[REDACTED]' : '';
  } else if (type === 'checkbox' || type === 'radio') {
    value = /** @type {HTMLInputElement} */ (field).checked ? 'checked' : 'unchecked';
  } else if (tag === 'SELECT') {
    const sel = /** @type {HTMLSelectElement} */ (field);
    const opt = sel.options?.[sel.selectedIndex];
    value = opt ? collapseWhitespace(opt.textContent || opt.value || '') : '';
  } else {
    value = collapseWhitespace(
      /** @type {HTMLInputElement} */ (field).value || field.getAttribute('value') || ''
    );
  }

  const nodeTag = tag === 'SELECT' ? 'select' : tag === 'TEXTAREA' ? 'textarea' : 'input';
  const ariaLabel = field.getAttribute('aria-label')?.trim() || '';
  const node = {
    tag: nodeTag,
    ...(nodeTag === 'input' ? { type } : {}),
    value,
    ...(placeholder ? { placeholder } : {}),
    ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
    _label: label,
    _sensitive: sensitive,
    _category: BLOCK_CATEGORIES.INTERACTIVE
  };
  if (field.hasAttribute('required') || field.getAttribute('aria-required') === 'true') {
    node.required = true;
  }
  if (readonly) {
    node.readonly = true;
  }
  if (disabled) {
    node.disabled = true;
  }
  if (field.getAttribute('aria-invalid') === 'true') {
    node.invalid = true;
  }
  if (isElementActive(field)) {
    node._active = true;
  }
  return node;
}

function extractFormTree(formEl, ctx) {
  const children = [];

  function walkForm(node) {
    for (const child of getEffectiveChildNodes(node, ctx.traverseOpts)) {
      if (child.nodeType !== 1) continue;
      const el = /** @type {Element} */ (child);
      if (!isElementVisible(el, ctx.visOpts)) continue;

      const tag = (el.tagName || '').toUpperCase();
      if (isRichCodeEditorRoot(el)) {
        const ed = extractRichEditorContent(el, detectCodeLanguage);
        if (ed) {
          const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
          children.push({
            tag: 'div',
            role: 'code-editor',
            ...(ed.language ? { language: ed.language } : {}),
            text: ed.text,
            ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
            _category: BLOCK_CATEGORIES.MAIN
          });
        }
        continue;
      }
      if (tag === 'LEGEND') {
        const legendText = collapseWhitespace(el.textContent || '');
        if (legendText) {
          children.push({
            tag: 'legend',
            text: legendText,
            _category: BLOCK_CATEGORIES.INTERACTIVE
          });
        }
        continue;
      }
      if (tag === 'LABEL') {
        const clone = el.cloneNode(true);
        for (const ctrl of clone.querySelectorAll('input, select, textarea, button')) ctrl.remove();
        const labelText = collapseWhitespace(clone.textContent || '');
        if (labelText) {
          children.push({
            tag: 'label',
            text: labelText,
            _category: BLOCK_CATEGORIES.INTERACTIVE
          });
        }
        // Unwrap any controls nested directly inside <label>
        for (const nested of el.querySelectorAll('input, select, textarea, button')) {
          if (!isElementVisible(nested, ctx.visOpts)) continue;
          const nestedTag = (nested.tagName || '').toUpperCase();
          if (nestedTag === 'BUTTON') {
            const b = extractButtonNode(nested, ctx);
            if (b) children.push(b);
          } else {
            const c = extractFormControlNode(nested, ctx);
            if (c) children.push(c);
          }
        }
        continue;
      }

      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        const ctrl = extractFormControlNode(el, ctx);
        if (ctrl) children.push(ctrl);
        continue;
      }

      if (tag === 'BUTTON' || (el.getAttribute('role') || '').toLowerCase() === 'button') {
        const b = extractButtonNode(el, ctx);
        if (b) children.push(b);
        continue;
      }

      walkForm(el);
    }
  }

  walkForm(formEl);
  if (children.length === 0) return null;

  const formNode = {
    tag: 'form',
    children,
    _category: BLOCK_CATEGORIES.INTERACTIVE
  };
  if (formEl.id) formNode._id = formEl.id;
  return formNode;
}

function extractButtonNode(el, ctx) {
  const inline = extractInlineRun(el, ctx);
  const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
  const titleAttr = el.getAttribute('title')?.trim() || '';
  const text = inline.text || ariaLabel || getAccessibleLabel(el, ctx.doc);
  if (!text) return null;

  const type = el.getAttribute('type')?.trim() || '';
  const node = {
    tag: 'button',
    ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
    ...(titleAttr && titleAttr !== text ? { title: titleAttr } : {}),
    ...(type ? { type } : {}),
    text,
    _category: BLOCK_CATEGORIES.INTERACTIVE
  };
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    node.disabled = true;
  }
  const expanded = el.getAttribute('aria-expanded');
  if (expanded === 'true' || expanded === 'false') {
    node._state = expanded === 'true' ? 'expanded' : 'collapsed';
  }
  const pressed = el.getAttribute('aria-pressed');
  if (pressed === 'true') {
    node._state = 'pressed';
  }
  if (isElementActive(el)) {
    node._active = true;
  }
  const formAttr = el.getAttribute('form');
  if (formAttr) {
    node._formId = formAttr;
  }
  const roleAttr = (el.getAttribute('role') || '').toLowerCase();
  if (roleAttr === 'tab') {
    node._role = 'tab';
  }
  return node;
}

function extractCodeNode(preEl, ctx) {
  const clone = preEl.cloneNode(true);
  for (const noise of clone.querySelectorAll(CODE_GUTTER_SELECTOR)) {
    noise.remove();
  }

  const codeEl = preEl.querySelector('code') || preEl;
  const classList = `${preEl.className || ''} ${codeEl.className || ''}`;
  const langMatch = classList.match(/(?:language-|lang-)([a-zA-Z0-9_+-]+)/);
  const explicitLang =
    langMatch?.[1] ||
    preEl.getAttribute('data-language') ||
    preEl.getAttribute('data-lang') ||
    codeEl.getAttribute('data-language') ||
    '';

  const rawCode = (clone.textContent || '').replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!rawCode.trim()) return null;

  const detected = detectCodeLanguage(rawCode, explicitLang);

  return {
    tag: 'pre',
    text: rawCode,
    _language: detected,
    _category: ctx.category
  };
}

function extractImageNode(el, ctx) {
  const isFigure = (el.tagName || '').toUpperCase() === 'FIGURE';
  const img = isFigure ? el.querySelector('img') : el;
  const caption = isFigure ? collapseWhitespace(el.querySelector('figcaption')?.textContent || '') : '';

  if (!img && !caption) return null;

  if (img) {
    const imgRole = (img.getAttribute('role') || '').toLowerCase();
    if (imgRole === 'presentation' || imgRole === 'none') return null;
    if (ctx.visOpts.layoutAvailable && !img.getAttribute('alt')?.trim()) {
      const rect = img.getBoundingClientRect();
      if (rect.width > 0 && rect.width <= 24 && rect.height > 0 && rect.height <= 24) {
        return null;
      }
    }
  }

  const hasAltAttr = img ? img.hasAttribute('alt') : false;
  const alt = img ? (hasAltAttr ? img.getAttribute('alt').trim() : null) : caption;
  const realSrc = img?.getAttribute('src') || '';
  const isDeferredLazy = Boolean(img && !realSrc && img.getAttribute('data-src'));
  const src = isDeferredLazy ? '' : resolveAbsoluteUrl(realSrc, ctx.baseUrl);

  if (!src && alt == null && !caption) return null;

  const node = {
    tag: 'img',
    src,
    alt,
    ...(isDeferredLazy ? { unloaded: true } : {}),
    _category: BLOCK_CATEGORIES.MEDIA
  };
  if (caption) node.caption = caption;
  return node;
}

function extractTableTree(tableEl, ctx) {
  const role = (tableEl.getAttribute('role') || '').toLowerCase();
  if (role === 'presentation' || role === 'none') return null;

  const isAriaGrid = role === 'table' || role === 'grid';
  const children = [];

  if (isAriaGrid) {
    const headerRows = [];
    const bodyRows = [];
    for (const rowEl of tableEl.querySelectorAll('[role="row"]')) {
      if (!isElementVisible(rowEl, ctx.visOpts)) continue;
      const colHeaders = Array.from(rowEl.querySelectorAll('[role="columnheader"]')).filter((c) =>
        isElementVisible(c, ctx.visOpts)
      );
      if (colHeaders.length > 0 && headerRows.length === 0) {
        headerRows.push({
          tag: 'tr',
          children: colHeaders.map((c) => ({ tag: 'th', text: extractInlineRun(c, ctx).text }))
        });
        continue;
      }
      const cells = Array.from(
        rowEl.querySelectorAll('[role="gridcell"], [role="cell"], [role="rowheader"]')
      ).filter((c) => isElementVisible(c, ctx.visOpts));
      if (cells.length > 0) {
        bodyRows.push({
          tag: 'tr',
          children: cells.map((c) => ({ tag: 'td', text: extractInlineRun(c, ctx).text }))
        });
      }
    }
    if (headerRows.length > 0) children.push({ tag: 'thead', children: headerRows });
    if (bodyRows.length > 0) children.push({ tag: 'tbody', children: bodyRows });
    if (children.length === 0) return null;
    return { tag: 'table', children, _category: ctx.category };
  }

  // Native HTML <table>
  const hasTh = Boolean(tableEl.querySelector('th, thead'));
  const directRows = Array.from(tableEl.querySelectorAll('tr')).filter((tr) =>
    isElementVisible(tr, ctx.visOpts)
  );
  if (!hasTh && directRows.length <= 2) {
    const maxCells = Math.max(0, ...directRows.map((tr) => tr.children.length));
    if (maxCells <= 1) return null;
  }

  const buildTr = (tr) => {
    const cells = [];
    for (const cell of tr.children) {
      const cTag = (cell.tagName || '').toUpperCase();
      if ((cTag !== 'TH' && cTag !== 'TD') || !isElementVisible(cell, ctx.visOpts)) continue;
      const inline = extractInlineRun(cell, ctx);
      const span = Math.min(8, Math.max(1, Number.parseInt(cell.getAttribute('colspan') || '1', 10) || 1));
      cells.push({
        tag: cTag.toLowerCase(),
        text: inline.text
      });
      for (let s = 1; s < span; s++) {
        cells.push({ tag: cTag.toLowerCase(), text: '' });
      }
    }
    return cells.length > 0 ? { tag: 'tr', children: cells } : null;
  };

  for (const section of tableEl.children) {
    const sTag = (section.tagName || '').toUpperCase();
    if (!isElementVisible(section, ctx.visOpts)) continue;
    if (sTag === 'THEAD' || sTag === 'TBODY' || sTag === 'TFOOT') {
      const rows = Array.from(section.children)
        .filter((r) => (r.tagName || '').toUpperCase() === 'TR' && isElementVisible(r, ctx.visOpts))
        .map(buildTr)
        .filter(Boolean);
      if (rows.length > 0) {
        children.push({ tag: sTag.toLowerCase(), children: rows });
      }
    } else if (sTag === 'TR') {
      const rowNode = buildTr(section);
      if (rowNode) children.push(rowNode);
    }
  }

  if (children.length === 0) return null;
  return { tag: 'table', children, _category: ctx.category };
}

function extractListTree(listEl, ctx) {
  const ordered = (listEl.tagName || '').toUpperCase() === 'OL';
  const tag = ordered ? 'ol' : 'ul';
  const items = [];

  for (const child of getEffectiveChildNodes(listEl, ctx.traverseOpts)) {
    if (child.nodeType !== 1) continue;
    const li = /** @type {Element} */ (child);
    const liTag = (li.tagName || '').toUpperCase();
    const liRole = (li.getAttribute('role') || '').toLowerCase();
    if ((liTag !== 'LI' && liRole !== 'listitem') || !isElementVisible(li, ctx.visOpts)) continue;

    const subNodes = [];
    const inlineTemp = ctx.doc.createElement('span');

    const flushInline = () => {
      if (inlineTemp.childNodes.length === 0) return;
      const inline = extractInlineRun(inlineTemp, ctx);
      inlineTemp.innerHTML = '';
      if (inline.hasLinks) {
        subNodes.push(...inline.inlineChildren);
      } else if (inline.text) {
        subNodes.push({ tag: 'text', text: inline.text, _markdown: inline.markdown });
      }
    };

    for (const liChild of getEffectiveChildNodes(li, ctx.traverseOpts)) {
      if (
        liChild.nodeType === 1 &&
        ((liChild.tagName || '').toUpperCase() === 'UL' ||
          (liChild.tagName || '').toUpperCase() === 'OL' ||
          liChild.getAttribute('role') === 'list')
      ) {
        flushInline();
        if (isElementVisible(liChild, ctx.visOpts)) {
          const nested = extractListTree(liChild, ctx);
          if (nested) subNodes.push(nested);
        }
      } else {
        inlineTemp.appendChild(liChild.cloneNode(true));
      }
    }
    flushInline();

    if (subNodes.length === 1 && subNodes[0].tag === 'text') {
      items.push({
        tag: 'li',
        text: subNodes[0].text,
        _markdown: subNodes[0]._markdown,
        _category: ctx.category
      });
    } else if (subNodes.length > 0) {
      items.push({
        tag: 'li',
        children: subNodes,
        _category: ctx.category
      });
    }
  }

  if (items.length === 0) return null;
  return { tag, children: items, _category: ctx.category };
}

/**
 * Extract Semantic Tree IR from a Document or Element.
 * @param {Document} doc
 * @param {{ mode?: string, targetElement?: Element | null, settings?: object }} [options]
 * @returns {object}
 */
export function extractDocument(doc, options = {}) {
  const settings = {
    ...DEFAULT_SETTINGS,
    ...options.settings,
    extraction: {
      ...DEFAULT_SETTINGS.extraction,
      ...(options.settings?.extraction || {})
    }
  };

  const rawMode = options.targetElement
    ? EXTRACTION_MODES.SELECTION
    : options.mode || settings.defaultMode || EXTRACTION_MODES.SMART;
  const mode = rawMode === 'full' ? EXTRACTION_MODES.DOM : rawMode;

  const layoutAvailable = hasLayoutEngine(doc);
  const visOpts = {
    layoutAvailable,
    skipBoilerplate: mode === EXTRACTION_MODES.SMART || mode === EXTRACTION_MODES.ARTICLE
  };

  const metadata = extractMetadata(doc);
  const warningSet = new Set(
    settings.extraction.warnOnDynamicContent
      ? detectDynamicContentWarnings(options.targetElement || doc.body || doc.documentElement, {
          layoutAvailable
        })
      : []
  );

  let root = options.targetElement || doc.body || doc.documentElement;
  if (mode === EXTRACTION_MODES.ARTICLE && !options.targetElement) {
    root = findArticleRoot(doc, visOpts);
  }

  const ctx = {
    doc,
    baseUrl: doc.location?.href || metadata.url,
    mode,
    viewportOnly: Boolean(options.viewportOnly),
    visOpts,
    traverseOpts: {
      traverseShadowDom: settings.extraction.traverseShadowDom,
      traverseSameOriginIframes: settings.extraction.traverseSameOriginIframes,
      warnings: warningSet
    },
    category: BLOCK_CATEGORIES.MAIN,
    nodeCount: 0,
    textLength: 0,
    maxDepth: settings.extraction.maxDepth || 32,
    maxNodes: settings.extraction.maxNodes || 25000,
    maxTextLength: settings.extraction.maxTextLength || 500000,
    truncatedByDepth: false,
    truncatedByNodes: false,
    truncatedByText: false
  };

  function extractElement(el, currentCategory, depth = 0) {
    if (ctx.truncatedByNodes || ctx.truncatedByText || !el || el.nodeType !== 1) return null;
    if (depth > ctx.maxDepth) {
      ctx.truncatedByDepth = true;
      return null;
    }
    ctx.nodeCount++;
    if (ctx.nodeCount > ctx.maxNodes) {
      ctx.truncatedByNodes = true;
      return null;
    }

    if (!isElementVisible(el, visOpts)) return null;
    if (ctx.viewportOnly && !isElementInViewport(el)) return null;

    const tagUpper = (el.tagName || '').toUpperCase();
    const role = (el.getAttribute('role') || '').toLowerCase();

    const nextCategory =
      tagUpper === 'NAV' || role === 'navigation' ? BLOCK_CATEGORIES.NAVIGATION : currentCategory;
    const prevCategory = ctx.category;
    ctx.category = nextCategory;

    try {
      // 1. Headings
      if (/^H[1-6]$/.test(tagUpper) || role === 'heading') {
        const level = /^H([1-6])$/.test(tagUpper)
          ? Number(tagUpper[1])
          : Math.min(6, Math.max(1, Number.parseInt(el.getAttribute('aria-level') || '2', 10) || 2));
        const inline = extractInlineRun(el, ctx);
        if (!inline.text) return null;
        const node = {
          tag: `h${level}`,
          text: inline.text,
          _markdown: inline.markdown,
          _category: nextCategory
        };
        if (inline.hasLinks) node.children = inline.inlineChildren;
        return node;
      }

      // 1b. File / UI Tabs (preserve semantic tab tag & established active state)
      if (isTabElement(el)) {
        const inline = extractInlineRun(el, ctx);
        const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
        const text = inline.text || ariaLabel || getAccessibleLabel(el, doc);
        if (!text) return null;
        const tabNode = {
          tag: 'tab',
          text,
          _category: nextCategory
        };
        if (isElementActive(el)) tabNode.active = true;
        if (tagUpper === 'A') {
          const href = resolveLinkHref(el.getAttribute('href'), ctx.baseUrl);
          if (href) tabNode.href = href;
        }
        if (ariaLabel && ariaLabel !== text) tabNode['aria-label'] = ariaLabel;
        if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
          tabNode.disabled = true;
        }
        return tabNode;
      }

      // 2. Rich Code Editors (CodeMirror, Monaco, Ace, contenteditable editors) & <pre> blocks
      if (isRichCodeEditorRoot(el)) {
        const ed = extractRichEditorContent(el, detectCodeLanguage);
        if (ed) {
          const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
          return {
            tag: 'div',
            role: 'code-editor',
            ...(ed.language ? { language: ed.language } : {}),
            text: ed.text,
            ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
            _category: nextCategory
          };
        }
      }

      if (tagUpper === 'PRE') {
        return extractCodeNode(el, ctx);
      }

      // 2b. Iframe preview frames (preserve presence even when cross-origin)
      if (tagUpper === 'IFRAME') {
        const title = getAccessibleLabel(el, doc) || el.getAttribute('name')?.trim() || '';
        const src = el.getAttribute('src')?.trim() || '';
        const frameNodes = [];
        let crossOrigin = false;

        if (src && doc.location?.origin && doc.location.origin !== 'null') {
          try {
            const frameOrigin = new URL(src, doc.location.href).origin;
            if (frameOrigin !== 'null' && frameOrigin !== doc.location.origin) {
              crossOrigin = true;
            }
          } catch {
            // Ignore malformed src
          }
        }

        if (!crossOrigin && ctx.traverseOpts.traverseSameOriginIframes !== false) {
          try {
            const frameDoc = /** @type {HTMLIFrameElement} */ (el).contentDocument;
            if (frameDoc && frameDoc.body) {
              for (const child of Array.from(frameDoc.body.childNodes)) {
                if (child.nodeType === 1) {
                  const ex = extractElement(/** @type {Element} */ (child), nextCategory, depth + 1);
                  if (ex) frameNodes.push(ex);
                }
              }
            } else {
              crossOrigin = true;
            }
          } catch {
            crossOrigin = true;
          }
        }
        return {
          tag: 'iframe',
          ...(title ? { title } : {}),
          ...(frameNodes.length > 0 ? { children: frameNodes } : {}),
          ...(crossOrigin ? { inaccessible: true, reason: 'cross-origin', _crossOrigin: true } : {}),
          _category: nextCategory
        };
      }

      // 3. Tables & ARIA grids
      if (tagUpper === 'TABLE' || role === 'table' || role === 'grid') {
        const tableNode = extractTableTree(el, ctx);
        if (tableNode) return tableNode;
        // Layout tables fall through as generic containers
      }

      // 4. Lists & Definition Lists
      if (tagUpper === 'UL' || tagUpper === 'OL' || role === 'list') {
        return extractListTree(el, ctx);
      }

      if (tagUpper === 'DL') {
        const dlChildren = [];
        for (const child of getEffectiveChildNodes(el, ctx.traverseOpts)) {
          if (child.nodeType !== 1) continue;
          const cEl = /** @type {Element} */ (child);
          const cTag = (cEl.tagName || '').toUpperCase();
          if ((cTag === 'DT' || cTag === 'DD') && isElementVisible(cEl, ctx.visOpts)) {
            const inline = extractInlineRun(cEl, ctx);
            if (inline.text) {
              dlChildren.push({
                tag: cTag.toLowerCase(),
                text: inline.text,
                _markdown: inline.markdown,
                _category: nextCategory
              });
            }
          }
        }
        if (dlChildren.length === 0) return null;
        return { tag: 'dl', children: dlChildren, _category: nextCategory };
      }

      // 4b. Accordions (<details>) — only extract body when expanded (`open`)
      if (tagUpper === 'DETAILS') {
        const isOpen = el.hasAttribute('open');
        const detailChildren = [];
        for (const child of getEffectiveChildNodes(el, ctx.traverseOpts)) {
          if (child.nodeType !== 1) continue;
          const cEl = /** @type {Element} */ (child);
          const cTag = (cEl.tagName || '').toUpperCase();
          if (cTag === 'SUMMARY') {
            const inline = extractInlineRun(cEl, ctx);
            if (inline.text) {
              detailChildren.push({
                tag: 'summary',
                text: inline.text,
                _markdown: inline.markdown,
                _category: nextCategory
              });
            }
          } else if (isOpen) {
            const extracted = extractElement(cEl, nextCategory, depth + 1);
            if (extracted) detailChildren.push(extracted);
          }
        }
        if (!isOpen) {
          warningSet.add('Collapsed <details> body content was not extracted.');
        }
        if (detailChildren.length === 0) return null;
        return {
          tag: 'details',
          ...(isOpen ? {} : { collapsed: true, _collapsed: true }),
          children: detailChildren,
          _category: nextCategory
        };
      }

      // 5. Forms
      if (tagUpper === 'FORM') {
        return extractFormTree(el, ctx);
      }

      // 6. Standalone Buttons
      if (tagUpper === 'BUTTON' || role === 'button') {
        return extractButtonNode(el, ctx);
      }

      // 7. Standalone Inputs outside <form>
      if ((tagUpper === 'INPUT' || tagUpper === 'SELECT' || tagUpper === 'TEXTAREA') && !el.closest('form')) {
        return extractFormControlNode(el, ctx);
      }

      // 8. Media (Images & Figures)
      if (tagUpper === 'IMG' || tagUpper === 'FIGURE') {
        return extractImageNode(el, ctx);
      }

      // 9. Standalone Links
      if (tagUpper === 'A') {
        const href = resolveLinkHref(el.getAttribute('href'), ctx.baseUrl);
        const inline = extractInlineRun(el, ctx);
        const text = inline.text || getAccessibleLabel(el, doc);
        if (!text) return null;
        const linkNode = {
          tag: 'a',
          text,
          ...(href ? { href } : {}),
          _category: nextCategory
        };
        if (isElementActive(el)) linkNode._active = true;
        if (el.getAttribute('aria-current') === 'page') linkNode._current = true;
        if (role) linkNode._role = role;
        return linkNode;
      }

      // 10. Paragraphs, Blockquotes, Summaries
      if (tagUpper === 'P' || tagUpper === 'BLOCKQUOTE' || tagUpper === 'SUMMARY') {
        const inline = extractInlineRun(el, ctx);
        if (!inline.text) return null;
        const node = {
          tag: tagUpper.toLowerCase(),
          text: inline.text,
          _markdown: inline.markdown,
          _category: nextCategory
        };
        if (inline.hasLinks) {
          node.children = inline.inlineChildren;
        }
        if (role === 'alert' || role === 'status') {
          node._role = role;
        }
        return node;
      }

      // 11. Accessible SVG
      if (tagUpper === 'SVG') {
        const label = getAccessibleLabel(el, doc);
        if (!label) return null;
        return {
          tag: 'img',
          src: '',
          alt: label,
          _category: BLOCK_CATEGORIES.MEDIA
        };
      }

      // 12. Structural containers (header, nav, main, section, article, aside, footer, div, etc.)
      const effectiveChildren = getEffectiveChildNodes(el, ctx.traverseOpts);
      const allPureInline =
        effectiveChildren.length > 0 && effectiveChildren.every((c) => isPureInlineNode(c, ctx));

      const containerHint = detectContainerHint(el);

      if (allPureInline && isDiscreteLabelGroup(effectiveChildren)) {
        const discreteChildren = [];
        for (const child of effectiveChildren) {
          if (child.nodeType !== 1) continue;
          const cEl = /** @type {Element} */ (child);
          if (!isElementVisible(cEl, { ...visOpts, allowSrOnly: true })) continue;
          const cTag = (cEl.tagName || '').toUpperCase();
          if (cTag === 'A') {
            const extractedLink = extractElement(cEl, nextCategory, depth + 1);
            if (extractedLink) discreteChildren.push(extractedLink);
          } else {
            const sub = extractInlineRun(cEl, ctx);
            const label = sub.text || getAccessibleLabel(cEl, doc);
            if (label) {
              discreteChildren.push({
                tag: cTag.toLowerCase(),
                text: label,
                ...(isElementActive(cEl) ? { active: true } : {}),
                _category: nextCategory
              });
            }
          }
        }
        if (discreteChildren.length > 0) {
          const outTag = STRUCTURAL_CONTAINER_TAGS.has(tagUpper) ? tagUpper.toLowerCase() : 'div';
          const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
          const titleAttr = el.getAttribute('title')?.trim() || '';
          const node = {
            tag: outTag,
            ...(role ? { role } : {}),
            ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
            ...(titleAttr ? { title: titleAttr } : {}),
            children: discreteChildren,
            _markdown: discreteChildren
              .map((c) => (c.tag === 'a' && c.href ? `[${c.text}](${c.href})` : c.text))
              .join(' · '),
            _category: nextCategory
          };
          if (role) node._role = role;
          if (containerHint) node._hint = containerHint;
          return node;
        }
      }

      if (allPureInline) {
        const inline = extractInlineRun(el, ctx);
        if (!inline.text) return null;
        const outTag = STRUCTURAL_CONTAINER_TAGS.has(tagUpper) ? tagUpper.toLowerCase() : 'div';
        const hasTextChildren = inline.inlineChildren.some((c) => c.tag === 'text');
        const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
        const titleAttr = el.getAttribute('title')?.trim() || '';

        if (
          ctx.mode !== EXTRACTION_MODES.DOM &&
          outTag === 'div' &&
          inline.hasLinks &&
          !hasTextChildren &&
          inline.inlineChildren.length === 1 &&
          !ariaLabel &&
          !titleAttr &&
          !role
        ) {
          const onlyLink = inline.inlineChildren[0];
          if (containerHint && !onlyLink._hint) onlyLink._hint = containerHint;
          return onlyLink;
        }

        const node = {
          tag: outTag,
          ...(role ? { role } : {}),
          ...(ariaLabel && ariaLabel !== inline.text ? { 'aria-label': ariaLabel } : {}),
          ...(titleAttr && titleAttr !== inline.text ? { title: titleAttr } : {}),
          _markdown: inline.markdown,
          _category: nextCategory
        };
        if (!inline.hasLinks || hasTextChildren) {
          node.text = inline.text;
        }
        if (inline.hasLinks) {
          node.children = inline.inlineChildren;
        }
        if (role) node._role = role;
        if (containerHint) node._hint = containerHint;
        if (isElementActive(el)) node._active = true;
        return node;
      }

      // Mixed or block children
      const childNodes = [];
      const inlineBuffer = [];

      const flushInlineBuf = () => {
        if (inlineBuffer.length === 0) return;
        const temp = doc.createElement('div');
        for (const n of inlineBuffer) temp.appendChild(n.cloneNode(true));
        inlineBuffer.length = 0;
        const inline = extractInlineRun(temp, ctx);
        if (inline.hasLinks) {
          childNodes.push(...inline.inlineChildren);
        } else if (inline.text) {
          childNodes.push({
            tag: 'div',
            text: inline.text,
            _markdown: inline.markdown,
            _category: nextCategory
          });
        }
      };

      for (const child of effectiveChildren) {
        if (ctx.truncatedByNodes || ctx.truncatedByText) break;
        if (child.nodeType === 3) {
          if ((child.nodeValue || '').trim() || inlineBuffer.length > 0) {
            inlineBuffer.push(child);
          }
          continue;
        }
        if (child.nodeType === 1) {
          const cEl = /** @type {Element} */ (child);
          if (isPureInlineNode(cEl, ctx)) {
            if (isElementVisible(cEl, { ...visOpts, allowSrOnly: true })) {
              inlineBuffer.push(cEl);
            }
          } else {
            flushInlineBuf();
            const extracted = extractElement(cEl, nextCategory, depth + 1);
            if (extracted) {
              ctx.textLength += (extracted.text || extracted.value || '').length;
              if (ctx.textLength > ctx.maxTextLength) {
                ctx.truncatedByText = true;
                break;
              }
              childNodes.push(extracted);
            }
          }
        }
      }
      flushInlineBuf();

      if (childNodes.length === 0) return null;

      const ariaLabel = el.getAttribute('aria-label')?.trim() || '';
      const titleAttr = el.getAttribute('title')?.trim() || '';

      // Collapse redundant <div> wrappers:
      // - In DOM mode: only collapse consecutive empty wrapper divs (div -> div) so parent-child fidelity holds.
      // - In Smart mode: collapse any single-child wrapper div without accessibility/role metadata.
      const canCollapseDiv =
        tagUpper === 'DIV' &&
        childNodes.length === 1 &&
        !ariaLabel &&
        !titleAttr &&
        !role &&
        (ctx.mode !== EXTRACTION_MODES.DOM || childNodes[0].tag === 'div');

      if (canCollapseDiv) {
        const only = childNodes[0];
        if (containerHint && !only._hint) only._hint = containerHint;
        return only;
      }

      const outTag = STRUCTURAL_CONTAINER_TAGS.has(tagUpper) ? tagUpper.toLowerCase() : 'div';
      const containerNode = {
        tag: outTag,
        ...(role ? { role } : {}),
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        ...(titleAttr ? { title: titleAttr } : {}),
        children: childNodes,
        _category: nextCategory
      };
      if (el.getAttribute('aria-modal') === 'true' || (tagUpper === 'DIALOG' && el.hasAttribute('open'))) {
        containerNode._modal = true;
      }
      if (role) containerNode._role = role;
      if (containerHint) containerNode._hint = containerHint;
      return containerNode;
    } finally {
      ctx.category = prevCategory;
    }
  }

  let content = [];
  if (root === doc.body || root === doc.documentElement) {
    for (const child of getEffectiveChildNodes(root, ctx.traverseOpts)) {
      if (ctx.truncatedByNodes || ctx.truncatedByText) break;
      if (child.nodeType === 1) {
        const extracted = extractElement(child, BLOCK_CATEGORIES.MAIN, 0);
        if (extracted) content.push(extracted);
      }
    }
  } else {
    const single = extractElement(root, BLOCK_CATEGORIES.MAIN, 0);
    if (single) content.push(single);
  }

  if (ctx.truncatedByDepth) {
    warningSet.add(`DOM depth limit reached (maxDepth: ${ctx.maxDepth}); deeper nodes were truncated.`);
  }
  if (ctx.truncatedByNodes) {
    warningSet.add(`Extraction node limit reached (maxNodes: ${ctx.maxNodes}); remaining nodes were truncated.`);
  }
  if (ctx.truncatedByText) {
    warningSet.add(`Extraction size limit reached (maxTextLength: ${ctx.maxTextLength}); remaining content was truncated.`);
  }
  metadata.warnings = Array.from(warningSet);

  return {
    version: IR_VERSION,
    mode,
    page: metadata,
    content
  };
}
