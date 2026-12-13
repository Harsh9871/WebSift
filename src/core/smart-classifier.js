import { IR_VERSION } from './constants.js';

const FILE_NAME_REGEX =
  /^[\w.-]+\.(html?|css|scss|less|js|mjs|cjs|jsx|ts|tsx|py|java|c|cpp|cc|h|hpp|go|rs|rb|php|json|ya?ml|toml|md|sql|sh|bash|xml|svg|txt|env)$/i;

const EXT_TO_LANG = {
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  json: 'json',
  md: 'markdown',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  go: 'go',
  rs: 'rust',
  java: 'java',
  rb: 'ruby',
  php: 'php'
};

const THEME_VALUE_REGEX = /\b(light|dark|system|auto)\b/i;

function languageFromFilename(name) {
  if (!name) return '';
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return EXT_TO_LANG[ext] || '';
}

function isCodeEditorNode(node) {
  return Boolean(node && (node.role === 'code-editor' || node.tag === 'editor'));
}

function isSimpleLeafItem(node) {
  if (!node || typeof node !== 'object') return false;
  if (
    node.tag === 'tab' ||
    node.tag === 'button' ||
    node.tag === 'a' ||
    node.tag === 'p' ||
    node.tag === 'div' ||
    node.tag === 'span' ||
    node.tag === 'li' ||
    node.tag === 'text'
  ) {
    return !node.children?.length && typeof node.text === 'string' && node.text.trim().length > 0 && node.text.trim().length <= 48;
  }
  return false;
}

function compressButtonOrLink(node) {
  if (!node) return null;
  if (node.tag === 'button') {
    if (node.disabled || node._state) {
      const obj = { label: node.text };
      if (node.disabled) obj.disabled = true;
      if (node._state) obj.state = node._state;
      return obj;
    }
    return node.text;
  }
  if (node.tag === 'a') {
    if (node._active) {
      return { label: node.text, active: true };
    }
    return node.text;
  }
  if (node.tag === 'select') {
    return node.value || node._label || 'Select';
  }
  return node.text || null;
}

function collectLeafControls(node, out = []) {
  if (!node) return out;
  if (node.tag === 'button' || node.tag === 'a' || node.tag === 'select') {
    if (node.text || node.value) out.push(node);
    return out;
  }
  for (const child of node.children || []) {
    collectLeafControls(child, out);
  }
  return out;
}

function collectDescendantTags(node, targetTags, out = []) {
  if (!node) return out;
  if (targetTags.has(node.tag) || (targetTags.has('editor') && isCodeEditorNode(node))) {
    out.push(node);
  }
  for (const child of node.children || []) {
    collectDescendantTags(child, targetTags, out);
  }
  return out;
}

function collectTexts(node, out = []) {
  if (!node) return out;
  if (
    node.text &&
    !node.children?.length &&
    node.tag !== 'button' &&
    node.tag !== 'input' &&
    node.tag !== 'tab' &&
    !isCodeEditorNode(node) &&
    node.tag !== 'pre'
  ) {
    out.push(node.text);
  }
  for (const child of node.children || []) {
    collectTexts(child, out);
  }
  return out;
}

/**
 * Detect whether a list of sibling nodes represents file tabs or generic UI tabs.
 * @param {object[]} items
 * @param {{ explicitTabContainer?: boolean }} [opts]
 * @returns {object | null}
 */
function classifyTabStrip(items, opts = {}) {
  if (!Array.isArray(items) || items.length < 2) return null;
  if (!items.every(isSimpleLeafItem)) return null;

  const fileCount = items.filter((i) => FILE_NAME_REGEX.test(i.text.trim())).length;
  const tabRoleCount = items.filter((i) => i.tag === 'tab' || i._role === 'tab').length;
  const isFileTabs = fileCount >= 2 && fileCount >= Math.ceil(items.length * 0.6);

  if (!isFileTabs && !opts.explicitTabContainer && tabRoleCount < 2) {
    return null;
  }

  const activeName = items.find((i) => i.active || i._active)?.text?.trim() || '';

  if (isFileTabs) {
    return {
      type: 'file-tabs',
      ...(activeName ? { active: activeName } : {}),
      files: items.map((i) => i.text.trim()),
      _activeItem: activeName
    };
  }

  return {
    type: 'tabs',
    ...(activeName ? { active: activeName } : {}),
    items: items.map((i) =>
      i.text.trim() === activeName ? { label: i.text.trim(), active: true } : i.text.trim()
    )
  };
}

function classifySearchInterface(node, externalSubmitButtons) {
  const children = node.children || [];
  const controls = children.filter(
    (c) => (c.tag === 'input' || c.tag === 'select' || c.tag === 'textarea') && !isCodeEditorNode(c)
  );
  if (controls.length !== 1) return null;

  const queryControl = controls[0];
  const isTextQuery =
    queryControl.tag === 'textarea' ||
    (queryControl.tag === 'input' && (queryControl.type === 'search' || queryControl.type === 'text'));
  if (!isTextQuery) return null;

  const buttons = children.filter((c) => c.tag === 'button');
  if (node._id && externalSubmitButtons.has(node._id)) {
    buttons.push(...externalSubmitButtons.get(node._id));
  }

  const actions = buttons.map(compressButtonOrLink).filter(Boolean);
  const hasSearchSignal =
    node._role === 'search' ||
    queryControl.type === 'search' ||
    /\bsearch\b/i.test(queryControl.placeholder || '') ||
    /\bsearch\b/i.test(queryControl['aria-label'] || '') ||
    actions.some((a) => /\bsearch\b/i.test(typeof a === 'string' ? a : a?.label || ''));

  if (!hasSearchSignal) return null;

  const input = { element: queryControl.tag };
  if (queryControl.placeholder) input.placeholder = queryControl.placeholder;
  if (queryControl.value) input.value = queryControl.value;

  return {
    type: 'search_interface',
    input,
    ...(actions.length > 0 ? { actions } : {})
  };
}

function classifyLabeledLinkGroup(node) {
  const children = node.children || [];
  if (children.length < 2) return null;

  const hasTextPrefix =
    children[0]?.tag === 'text' &&
    children.slice(1).length >= 2 &&
    children.slice(1).every((c) => c.tag === 'a');

  if (hasTextPrefix) {
    const links = children.slice(1);
    return {
      type: 'link_group',
      label: children[0].text,
      items: links.map((l) => (l._active || l._current ? { label: l.text, active: true } : l.text))
    };
  }

  if (
    children.length >= 2 &&
    children.every((c) => c.tag === 'a' && (c.text || '').length <= 36)
  ) {
    return {
      type: 'navigation',
      items: children.map((l) => (l._active || l._current ? { label: l.text, active: true } : l.text))
    };
  }

  return null;
}

function classifyFormNode(node, externalSubmitButtons) {
  const searchUi = classifySearchInterface(node, externalSubmitButtons);
  if (searchUi) return searchUi;

  const children = node.children || [];
  const editors = children.filter(isCodeEditorNode);
  const controls = children.filter(
    (c) => (c.tag === 'input' || c.tag === 'select' || c.tag === 'textarea') && !isCodeEditorNode(c)
  );

  // If a <form> only wraps a code editor and no regular form fields, classify as code-editor
  if (editors.length > 0 && controls.length === 0) {
    const ed = editors[0];
    const lang = ed.language || ed._language || '';
    return {
      type: 'code-editor',
      ...(lang ? { language: lang } : {}),
      content: ed.value ?? ed.text
    };
  }

  const legend = children.find((c) => c.tag === 'legend')?.text || '';
  const fields = [];
  const actions = [];
  let pendingLabel = '';

  for (const child of children) {
    if (child.tag === 'legend') continue;
    if (child.tag === 'label') {
      pendingLabel = child.text || '';
      continue;
    }
    if (child.tag === 'button') {
      pendingLabel = '';
      actions.push(compressButtonOrLink(child));
      continue;
    }
    if (child.tag === 'input' || child.tag === 'select' || child.tag === 'textarea') {
      const label = pendingLabel || child._label || child.type || child.tag;
      pendingLabel = '';
      const field = {
        label,
        type: child.type || child.tag
      };
      if (child.value !== undefined && child.value !== '') field.value = child.value;
      if (child.required || child._required) field.required = true;
      if (child.readonly || child._readonly) field.readonly = true;
      if (child.disabled) field.disabled = true;
      if (child.invalid) field.invalid = true;
      if (child._sensitive) field.sensitive = true;
      fields.push(field);
    }
  }

  if (node._id && externalSubmitButtons.has(node._id)) {
    for (const btn of externalSubmitButtons.get(node._id)) {
      actions.push(compressButtonOrLink(btn));
    }
  }

  if (fields.length === 0 && actions.length === 0) return null;

  const out = { type: 'form' };
  if (legend) out.name = legend;
  if (fields.length > 0) out.fields = fields;
  if (actions.length > 0) out.actions = actions;
  if (node._id) out.submitTarget = `#${node._id}`;
  return out;
}

function classifyPreviewContainer(node) {
  const disallowed = collectDescendantTags(node, new Set(['editor', 'pre', 'form', 'table', 'article']));
  if (disallowed.length > 0) return null;

  const iframes = collectDescendantTags(node, new Set(['iframe']));
  if (iframes.length === 0 && node._hint !== 'preview') return null;

  const controls = collectLeafControls(node);
  const inputs = collectDescendantTags(node, new Set(['input']));
  const actions = controls.map(compressButtonOrLink).filter(Boolean);
  const addressInput = inputs.find(
    (inp) => inp.value && (inp.readonly || inp._readonly || inp.type === 'text' || inp.type === 'url')
  );

  const out = { type: 'preview' };
  if (actions.length > 0) out.actions = actions;
  if (addressInput?.value) out.address = addressInput.value;

  const sameOriginChildren = iframes.flatMap((f) => f.children || []);
  if (sameOriginChildren.length > 0) {
    out.content = classifyNodes(sameOriginChildren);
  }
  return out;
}

function classifyConsoleContainer(node) {
  const isConsole = node._role === 'log' || node._role === 'status' || node._hint === 'console';
  if (!isConsole) return null;
  const disallowed = collectDescendantTags(node, new Set(['editor', 'iframe', 'form', 'table']));
  if (disallowed.length > 0) return null;

  const controls = collectLeafControls(node);
  const texts = collectTexts(node);
  const actions = controls.map(compressButtonOrLink).filter(Boolean);
  const status = texts.find((t) => t.length <= 80) || '';

  const out = { type: 'console' };
  if (status) out.status = status;
  if (actions.length > 0) out.actions = actions;
  return out;
}

function classifySettingsNode(node) {
  const disallowed = collectDescendantTags(node, new Set(['editor', 'iframe', 'form', 'table', 'article']));
  if (disallowed.length > 0) return null;
  const texts = collectTexts(node);
  const controls = collectLeafControls(node);
  const combined = [...texts, ...controls.map((c) => c.text || c.value || '')].join(' ');
  const themeMatch = combined.match(THEME_VALUE_REGEX);

  if (node._hint === 'settings' || (/theme/i.test(combined) && themeMatch)) {
    const out = { type: 'settings' };
    if (themeMatch) {
      out.theme = themeMatch[1][0].toUpperCase() + themeMatch[1].slice(1).toLowerCase();
    } else if (controls.length > 0) {
      out.items = controls.map(compressButtonOrLink).filter(Boolean);
    }
    return out;
  }
  return null;
}

function classifyToolbarNode(node) {
  const isExplicitToolbar =
    node._role === 'toolbar' || node._role === 'menubar' || node._hint === 'toolbar';
  const editors = collectDescendantTags(node, new Set(['editor', 'pre', 'table', 'form', 'iframe']));
  if (editors.length > 0) return null;

  const controls = collectLeafControls(node);
  const texts = collectTexts(node);
  const hasLongProse = texts.some((t) => t.length > 80);

  if (!isExplicitToolbar) {
    if (hasLongProse || controls.length < 2) return null;
    if (node.tag !== 'header' && texts.length > controls.length) return null;
  }

  if (controls.length === 0) return null;
  return {
    type: 'toolbar',
    items: controls.map(compressButtonOrLink).filter(Boolean)
  };
}

function classifyNavigationNode(node) {
  const items = [];
  const seen = new Set();
  const walk = (n) => {
    if (!n) return;
    if (n.tag === 'a') {
      const label = (n.text || '').trim();
      if (!label || seen.has(label)) return;
      seen.add(label);
      items.push(n._active || n._current ? { label, active: true } : label);
      return;
    }
    for (const c of n.children || []) walk(c);
  };
  walk(node);
  if (items.length === 0) return null;
  return { type: 'navigation', items };
}

function convertStandardBlock(node, externalSubmitButtons) {
  if (!node) return null;

  if (isCodeEditorNode(node)) {
    const lang = node.language || node._language || '';
    return {
      type: 'code-editor',
      ...(lang ? { language: lang } : {}),
      content: node.value ?? node.text
    };
  }

  if (node.tag === 'tab') {
    return {
      type: 'tabs',
      ...(node.active ? { active: node.text } : {}),
      items: [node.active ? { label: node.text, active: true } : node.text]
    };
  }

  if (node.tag === 'pre') {
    return {
      type: 'code',
      ...(node._language ? { language: node._language } : {}),
      content: node.text
    };
  }

  if (node.tag === 'nav' || node._role === 'navigation') {
    return classifyNavigationNode(node);
  }

  if (node.tag === 'form') {
    return classifyFormNode(node, externalSubmitButtons);
  }

  if (node.tag === 'table') {
    const headers = [];
    const rows = [];
    const walkTable = (n, inHead) => {
      for (const c of n.children || []) {
        if (c.tag === 'thead') walkTable(c, true);
        else if (c.tag === 'tbody' || c.tag === 'tfoot') walkTable(c, false);
        else if (c.tag === 'tr') {
          const cells = (c.children || []).map((cell) => cell.text || '');
          const allTh = (c.children || []).every((cell) => cell.tag === 'th');
          if (headers.length === 0 && (inHead || allTh)) headers.push(...cells);
          else if (cells.length > 0) rows.push(cells);
        }
      }
    };
    walkTable(node, false);
    if (headers.length === 0 && rows.length === 0) return null;
    return {
      type: 'table',
      ...(headers.length > 0 ? { headers } : {}),
      rows
    };
  }

  if (node.tag === 'ul' || node.tag === 'ol') {
    const mapItems = (items) =>
      (items || []).map((li) => {
        if (!li.children?.length) return li.text || '';
        const textPart = li.children
          .filter((c) => c.tag !== 'ul' && c.tag !== 'ol')
          .map((c) => (c.tag === 'a' && c.href ? { text: c.text, href: c.href } : c.text))
          .filter(Boolean);
        const nested = li.children.filter((c) => c.tag === 'ul' || c.tag === 'ol');
        if (nested.length === 0 && textPart.length === 1 && typeof textPart[0] === 'string') {
          return textPart[0];
        }
        return {
          text: textPart.map((p) => (typeof p === 'string' ? p : p.text)).join(' '),
          ...(nested.length > 0 ? { children: mapItems(nested[0].children) } : {})
        };
      });
    const listObj = {
      type: 'list',
      ...(node.tag === 'ol' ? { ordered: true } : {}),
      items: mapItems(node.children)
    };
    return listObj;
  }

  if (node.tag === 'dl') {
    const entries = [];
    let term = '';
    for (const c of node.children || []) {
      if (c.tag === 'dt') term = c.text || '';
      else if (c.tag === 'dd') {
        entries.push(term ? { term, definition: c.text || '' } : { definition: c.text || '' });
        term = '';
      }
    }
    return entries.length > 0 ? { type: 'definition-list', items: entries } : null;
  }

  if (node.tag === 'details') {
    const summary = node.children?.find((c) => c.tag === 'summary')?.text || '';
    const rest = (node.children || []).filter((c) => c.tag !== 'summary');
    const content = classifyNodes(rest, externalSubmitButtons);
    return {
      type: 'details',
      ...(summary ? { summary } : {}),
      ...(node._collapsed ? { collapsed: true } : {}),
      ...(content.length > 0 ? { content } : {})
    };
  }

  if (/^h([1-6])$/.test(node.tag)) {
    return { type: 'heading', level: Number(node.tag[1]), text: node.text };
  }

  if (node.tag === 'p' || node.tag === 'blockquote') {
    const out = { type: node.tag === 'blockquote' ? 'quote' : 'paragraph', text: node.text };
    if (node._role === 'alert' || node._role === 'status') out.role = node._role;
    const links = (node.children || []).filter((c) => c.tag === 'a' && c.href);
    if (links.length > 0) {
      out.links = links.map((l) => ({ text: l.text, href: l.href }));
    }
    return out;
  }

  if (node.tag === 'img') {
    const out = {
      type: 'image',
      alt: node.alt ?? null
    };
    if (node.src) out.src = node.src;
    if (node.caption) out.caption = node.caption;
    return out;
  }

  if (node.tag === 'button') {
    const out = { type: 'button', label: node.text };
    if (node.disabled) out.disabled = true;
    if (node._state) out.state = node._state;
    return out;
  }

  if (node.tag === 'a') {
    const out = { type: 'link', text: node.text, ...(node.href ? { href: node.href } : {}) };
    if (node._active) out.active = true;
    return out;
  }

  if (node.tag === 'input' || node.tag === 'select' || node.tag === 'textarea') {
    const out = {
      type: 'input',
      inputType: node.type || node.tag,
      ...(node._label ? { label: node._label } : {})
    };
    if (node.value) out.value = node.value;
    if (node.readonly || node._readonly) out.readonly = true;
    if (node.disabled) out.disabled = true;
    if (node.required || node._required) out.required = true;
    if (node.invalid) out.invalid = true;
    return out;
  }

  if (
    node.tag === 'span' ||
    node.tag === 'time' ||
    node.tag === 'kbd' ||
    node.tag === 'mark' ||
    node.tag === 'small' ||
    node.tag === 'abbr'
  ) {
    return node.text ? { type: 'label', text: node.text } : null;
  }

  if (node.tag === 'iframe') {
    return {
      type: 'iframe',
      ...(node.title ? { title: node.title } : {}),
      ...(node.inaccessible ? { inaccessible: true, reason: node.reason || 'cross-origin' } : {})
    };
  }

  return node.text ? { type: node.tag === 'footer' ? 'footer' : 'text', text: node.text } : null;
}

function classifyCardList(node, externalSubmitButtons) {
  const children = node.children || [];
  if (children.length < 2) return null;
  if (node.tag !== 'div' && node.tag !== 'section' && node.tag !== 'ul' && node.tag !== 'ol') {
    return null;
  }

  const cardLikeChildren = children.filter(
    (c) =>
      (c.tag === 'article' || c.tag === 'div' || c.tag === 'li' || c.tag === 'section') &&
      Array.isArray(c.children) &&
      c.children.length >= 2
  );
  if (cardLikeChildren.length < 2 || cardLikeChildren.length < Math.ceil(children.length * 0.7)) {
    return null;
  }

  const cards = [];
  for (const child of cardLikeChildren) {
    const inner = classifyNodes(child.children, externalSubmitButtons);
    if (inner.length < 2) continue;
    const titleNode = inner.find((x) => x.type === 'heading' || x.type === 'link');
    if (!titleNode) continue;
    const rest = inner.filter((x) => x !== titleNode);
    cards.push({
      type: 'card',
      title: titleNode.text,
      ...(titleNode.href ? { href: titleNode.href } : {}),
      items: rest
    });
  }

  if (cards.length < 2) return null;
  return {
    type: 'card_list',
    items: cards
  };
}

/**
 * Merge adjacent file-tabs + code-editor items and group section headings cleanly.
 */
function postGroupLayout(items) {
  const merged = [];
  for (let i = 0; i < items.length; i++) {
    const curr = items[i];
    const next = items[i + 1];

    // Merge file-tabs + code-editor into unified editor group
    if (curr?.type === 'file-tabs' && next?.type === 'code-editor') {
      const activeName = curr.active || curr.files[0];
      const files = curr.files.map((name) =>
        name === activeName ? { name, active: true } : { name }
      );
      const language = next.language || languageFromFilename(activeName);
      merged.push({
        type: 'editor',
        ...(language ? { language } : {}),
        files,
        content: next.content
      });
      i++;
      continue;
    }

    // Also handle code-editor immediately followed by file-tabs
    if (curr?.type === 'code-editor' && next?.type === 'file-tabs') {
      const activeName = next.active || next.files[0];
      const files = next.files.map((name) =>
        name === activeName ? { name, active: true } : { name }
      );
      const language = curr.language || languageFromFilename(activeName);
      merged.push({
        type: 'editor',
        ...(language ? { language } : {}),
        files,
        content: curr.content
      });
      i++;
      continue;
    }

    // Clean internal _activeItem helper if file-tabs stayed standalone
    if (curr?.type === 'file-tabs' && '_activeItem' in curr) {
      const { _activeItem, ...rest } = curr;
      merged.push(rest);
      continue;
    }

    merged.push(curr);
  }
  return merged;
}

function classifyNodes(nodes, externalSubmitButtons = new Map()) {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];

  const result = [];
  let i = 0;

  while (i < nodes.length) {
    const node = nodes[i];

    // Skip external buttons already attached to a <form> via form="id"
    if (node.tag === 'button' && node._formId && externalSubmitButtons.has(node._formId)) {
      i++;
      continue;
    }

    // Check if a run of consecutive simple sibling leaves forms a file-tabs strip
    if (isSimpleLeafItem(node)) {
      const run = [node];
      let j = i + 1;
      while (j < nodes.length && isSimpleLeafItem(nodes[j])) {
        run.push(nodes[j]);
        j++;
      }
      const tabs = classifyTabStrip(run);
      if (tabs) {
        result.push(tabs);
        i = j;
        continue;
      }
    }

    i++;

    // Container classification (Order matters: specific UI patterns before generic sections)
    if (node.children && node.children.length > 0) {
      if (node._role === 'tablist' || node._hint === 'tabs') {
        const tabs = classifyTabStrip(node.children, { explicitTabContainer: true });
        if (tabs) {
          result.push(tabs);
          continue;
        }
      }

      if (node.tag === 'nav' || node._role === 'navigation') {
        const nav = classifyNavigationNode(node);
        if (nav) result.push(nav);
        continue;
      }

      if (node._role === 'search') {
        const searchUi = classifySearchInterface(node, externalSubmitButtons);
        if (searchUi) {
          result.push(searchUi);
          continue;
        }
      }

      const linkGroup = classifyLabeledLinkGroup(node);
      if (linkGroup) {
        result.push(linkGroup);
        continue;
      }

      const cardList = classifyCardList(node, externalSubmitButtons);
      if (cardList) {
        result.push(cardList);
        continue;
      }

      const preview = classifyPreviewContainer(node);
      if (preview) {
        result.push(preview);
        continue;
      }

      const consolePanel = classifyConsoleContainer(node);
      if (consolePanel) {
        result.push(consolePanel);
        continue;
      }

      const settings = classifySettingsNode(node);
      if (settings) {
        result.push(settings);
        continue;
      }

      const toolbar = classifyToolbarNode(node);
      if (toolbar) {
        result.push(toolbar);
        continue;
      }

      if (node.tag === 'form') {
        const form = classifyFormNode(node, externalSubmitButtons);
        if (form) result.push(form);
        continue;
      }

      if (node.tag === 'table' || node.tag === 'ul' || node.tag === 'ol' || node.tag === 'dl' || node.tag === 'details') {
        const block = convertStandardBlock(node, externalSubmitButtons);
        if (block) result.push(block);
        continue;
      }

      // Generic container (main, section, article, aside, header, footer, div, modal dialog)
      const innerLayout = classifyNodes(node.children, externalSubmitButtons);
      if (innerLayout.length === 0) continue;

      if (node._modal || node.tag === 'dialog' || node._role === 'dialog') {
        const modalObj = {
          type: 'modal',
          ...(node['aria-label'] || node.title ? { title: node['aria-label'] || node.title } : {}),
          items: innerLayout
        };
        result.push(modalObj);
        continue;
      }

      // Unwrap main/div if it just wraps classified layout blocks
      if (node.tag === 'main' || node.tag === 'div' || node.tag === 'header') {
        result.push(...innerLayout);
      } else if (innerLayout.length === 1 && (node.tag === 'section' || node.tag === 'article')) {
        result.push(innerLayout[0]);
      } else {
        const firstHeadingIdx = innerLayout.findIndex((item) => item.type === 'heading');
        if (node.tag === 'section' || node.tag === 'article' || node.tag === 'aside') {
          const sectionObj = {
            type: node.tag === 'aside' ? 'sidebar' : node.tag === 'article' ? 'article' : 'section'
          };
          if (firstHeadingIdx === 0) {
            sectionObj.heading = innerLayout[0].text;
            sectionObj.items = innerLayout.slice(1);
          } else {
            sectionObj.items = innerLayout;
          }
          if (sectionObj.items.length === 0 && !sectionObj.heading) continue;
          result.push(sectionObj);
        } else {
          result.push(...innerLayout);
        }
      }
      continue;
    }

    // Leaf node classification
    if (node.tag === 'iframe') {
      result.push({ type: 'preview' });
      continue;
    }

    const leafSettings = classifySettingsNode(node);
    if (leafSettings) {
      result.push(leafSettings);
      continue;
    }

    const leafConsole = classifyConsoleContainer(node);
    if (leafConsole) {
      result.push(leafConsole);
      continue;
    }

    const converted = convertStandardBlock(node, externalSubmitButtons);
    if (converted) result.push(converted);
  }

  return postGroupLayout(result);
}

/**
 * Collect external buttons linked via `form="id"` so they stay associated with their form.
 */
function indexExternalFormButtons(nodes, map = new Map()) {
  for (const n of nodes || []) {
    if (n.tag === 'button' && n._formId) {
      if (!map.has(n._formId)) map.set(n._formId, []);
      map.get(n._formId).push(n);
    }
    if (n.children) indexExternalFormButtons(n.children, map);
  }
  return map;
}

/**
 * Stage 2 & 3: Transform a Stage 1 Semantic Tree IR into a compressed,
 * semantically grouped Smart Mode layout document.
 * @param {object} docIr
 * @returns {object}
 */
export function buildSmartLayout(docIr) {
  const page = docIr?.page || {};
  const externalButtons = indexExternalFormButtons(docIr?.content || []);
  const layout = classifyNodes(docIr?.content || [], externalButtons);

  const metadata = {
    title: page.title || '',
    url: page.url || '',
    ...(page.language ? { language: page.language } : {}),
    ...(page.viewport ? { viewport: page.viewport } : {}),
    ...(page.description ? { description: page.description } : {}),
    ...(page.rawHtmlBytes ? { rawHtmlBytes: page.rawHtmlBytes } : {}),
    ...(page.rawEstimatedTokens ? { rawEstimatedTokens: page.rawEstimatedTokens } : {})
  };

  const out = {
    version: docIr?.version || IR_VERSION,
    mode: docIr?.mode || 'smart',
    metadata,
    ...(page.warnings && page.warnings.length > 0 ? { warnings: page.warnings } : {}),
    layout
  };

  return out;
}
