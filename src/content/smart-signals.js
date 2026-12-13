/**
 * Stage 1 (Detection) helpers for generic HTML/ARIA/editor pattern recognition.
 * Zero site-specific rules: relies purely on standard DOM, ARIA, and editor engine signatures.
 */

const ACTIVE_CLASS_REGEX = /\b(active|selected|current|is-active|is-selected)\b/i;
const EDITOR_HINT_REGEX = /\b(editor|codemirror|cm-editor|monaco-editor|ace_editor|code-editor|source-editor)\b/i;
const PREVIEW_HINT_REGEX = /\b(preview|browser-preview|output-frame|sandbox-frame)\b/i;
const CONSOLE_HINT_REGEX = /\b(console|terminal|output-panel|status-bar|log-panel)\b/i;
const SETTINGS_HINT_REGEX = /\b(settings|preferences|theme-switch|theme-toggle)\b/i;
const TOOLBAR_HINT_REGEX = /\b(toolbar|action-bar|menubar|top-bar|topbar|header-actions)\b/i;
const TABS_HINT_REGEX = /\b(tabs?|tablist|file-tabs|tab-bar)\b/i;

const EDITOR_GUTTER_SELECTOR =
  '.cm-gutters, .CodeMirror-gutters, .CodeMirror-linenumber, .margin, .line-numbers, .ace_gutter, .gutter, .linenumber';

const EDITOR_LINE_SELECTOR = '.cm-line, .CodeMirror-line, .view-line, .ace_line';

const TAB_FILE_NAME_REGEX =
  /^[\w.-]+\.(html?|css|scss|less|js|mjs|cjs|jsx|ts|tsx|py|java|c|cpp|cc|h|hpp|go|rs|rb|php|json|ya?ml|toml|md|sql|sh|bash|xml|svg|txt|env)$/i;

/**
 * Determine if an element is currently active/selected via ARIA or standard state classes.
 * @param {Element} el
 * @returns {boolean}
 */
export function isElementActive(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.getAttribute('aria-selected') === 'true') return true;
  if (el.getAttribute('aria-pressed') === 'true') return true;
  const current = el.getAttribute('aria-current');
  if (current && current !== 'false') return true;
  if (el.getAttribute('data-active') === 'true' || el.getAttribute('data-state') === 'active') {
    return true;
  }
  const cls = typeof el.className === 'string' ? el.className : '';
  return ACTIVE_CLASS_REGEX.test(cls);
}

/**
 * Determine whether an element is a UI tab or file tab based on ARIA roles
 * or sibling filename tab strips.
 * @param {Element} el
 * @returns {boolean}
 */
export function isTabElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (role === 'tab') return true;

  const tag = (el.tagName || '').toUpperCase();
  if (tag !== 'BUTTON' && tag !== 'A' && tag !== 'DIV' && tag !== 'SPAN' && tag !== 'P' && tag !== 'LI') {
    return false;
  }

  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 48) return false;
  if (el.querySelector('p, div, table, form, ul, ol, pre, textarea')) return false;

  const parent = el.parentElement;
  if (!parent) return false;
  if ((parent.getAttribute('role') || '').toLowerCase() === 'tablist') return true;

  if (TAB_FILE_NAME_REGEX.test(text)) {
    let siblingFileCount = 0;
    for (const sib of parent.children) {
      const sibText = (sib.textContent || '').replace(/\s+/g, ' ').trim();
      if (sibText && sibText.length <= 48 && TAB_FILE_NAME_REGEX.test(sibText)) {
        siblingFileCount++;
      }
    }
    return siblingFileCount >= 2;
  }

  return false;
}

/**
 * Infer a generic UI role hint from ARIA role, id, className, and aria-label.
 * @param {Element} el
 * @returns {string}
 */
export function detectContainerHint(el) {
  if (!el || el.nodeType !== 1) return '';
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (role === 'toolbar' || role === 'menubar') return 'toolbar';
  if (role === 'tablist') return 'tabs';
  if (role === 'log' || role === 'status') return 'console';

  const sig = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('aria-label') || ''}`.trim();
  if (!sig) return '';
  if (TABS_HINT_REGEX.test(sig)) return 'tabs';
  if (TOOLBAR_HINT_REGEX.test(sig)) return 'toolbar';
  if (PREVIEW_HINT_REGEX.test(sig)) return 'preview';
  if (CONSOLE_HINT_REGEX.test(sig)) return 'console';
  if (SETTINGS_HINT_REGEX.test(sig)) return 'settings';
  if (EDITOR_HINT_REGEX.test(sig)) return 'editor';
  return '';
}

/**
 * Check whether an element is a recognized rich code-editor root (CodeMirror, Monaco, Ace).
 * @param {Element} el
 * @returns {boolean}
 */
export function isRichCodeEditorRoot(el) {
  if (!el || el.nodeType !== 1) return false;
  if (
    el.classList?.contains('cm-editor') ||
    el.classList?.contains('CodeMirror') ||
    el.classList?.contains('monaco-editor') ||
    el.classList?.contains('ace_editor')
  ) {
    return true;
  }
  if (el.getAttribute('contenteditable') === 'true') {
    const sig = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('aria-label') || ''}`;
    return EDITOR_HINT_REGEX.test(sig) || Boolean(el.getAttribute('data-language') || el.getAttribute('data-mode-id'));
  }
  return false;
}

/**
 * Check whether a <textarea> represents a code editor rather than a normal form field.
 * @param {Element} textarea
 * @returns {boolean}
 */
export function isCodeTextarea(textarea) {
  if (!textarea || (textarea.tagName || '').toUpperCase() !== 'TEXTAREA') return false;
  if (textarea.getAttribute('data-language') || textarea.getAttribute('data-lang') || textarea.getAttribute('data-mode')) {
    return true;
  }
  const sig = `${textarea.id || ''} ${textarea.getAttribute('name') || ''} ${typeof textarea.className === 'string' ? textarea.className : ''} ${textarea.getAttribute('aria-label') || ''}`;
  if (EDITOR_HINT_REGEX.test(sig)) return true;

  // Check if inside an editor container or accompanied by line-number gutters
  const parent = textarea.parentElement;
  if (parent) {
    const parentSig = `${parent.id || ''} ${typeof parent.className === 'string' ? parent.className : ''}`;
    if (EDITOR_HINT_REGEX.test(parentSig)) return true;
    if (parent.querySelector('.line-numbers, .gutter, [role="tablist"]')) return true;
  }

  // Code-like attributes + code content heuristic
  const val = /** @type {HTMLTextAreaElement} */ (textarea).value || textarea.textContent || '';
  if (textarea.getAttribute('spellcheck') === 'false' && /[<>{};()=>]/.test(val) && val.includes('\n')) {
    return true;
  }
  return false;
}

/**
 * Extract clean code text and language hint from a rich editor DOM subtree or code textarea.
 * @param {Element} el
 * @param {(code: string, explicitLang: string) => string} detectLanguageFn
 * @returns {{ text: string, language: string } | null}
 */
export function extractRichEditorContent(el, detectLanguageFn) {
  const tag = (el.tagName || '').toUpperCase();
  const explicitLang =
    el.getAttribute('data-language') ||
    el.getAttribute('data-lang') ||
    el.getAttribute('data-mode-id') ||
    el.getAttribute('data-mode') ||
    el.querySelector('[data-mode-id], [data-language], [data-lang]')?.getAttribute('data-mode-id') ||
    el.querySelector('[data-language]')?.getAttribute('data-language') ||
    '';

  let text = '';
  if (tag === 'TEXTAREA') {
    text = /** @type {HTMLTextAreaElement} */ (el).value || el.textContent || '';
  } else {
    const clone = el.cloneNode(true);
    for (const gutter of clone.querySelectorAll(EDITOR_GUTTER_SELECTOR)) {
      gutter.remove();
    }
    const lines = Array.from(clone.querySelectorAll(EDITOR_LINE_SELECTOR));
    if (lines.length > 0) {
      text = lines.map((l) => (l.textContent || '').replace(/\u00A0/g, ' ')).join('\n');
    } else {
      const contentEl =
        clone.querySelector('.cm-content, .CodeMirror-code, .view-lines, .ace_text-layer') || clone;
      text = (contentEl.textContent || '').replace(/\u00A0/g, ' ');
    }
  }

  const normalized = text.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!normalized.trim()) return null;

  let classLang = '';
  const classMatch = (typeof el.className === 'string' ? el.className : '').match(
    /(?:language-|lang-|mode-)([a-zA-Z0-9_+-]+)/
  );
  if (classMatch) classLang = classMatch[1];

  const language = detectLanguageFn(normalized, explicitLang || classLang);
  return { text: normalized, language };
}
