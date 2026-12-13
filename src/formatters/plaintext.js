/**
 * Format a filtered Semantic Tree IR document into compact, minimal-overhead Plain Text.
 */

function formatPlainList(listNode, depth = 0) {
  const ordered = listNode.tag === 'ol';
  const indent = '  '.repeat(depth);
  const lines = [];
  const items = listNode.children || [];

  for (let i = 0; i < items.length; i++) {
    const li = items[i];
    const marker = ordered ? `${i + 1}.` : '-';

    if (!li.children || li.children.length === 0) {
      lines.push(`${indent}${marker} ${li.text || ''}`.trimEnd());
      continue;
    }

    const inlineParts = [];
    const nestedLists = [];
    for (const child of li.children) {
      if (child.tag === 'ul' || child.tag === 'ol') {
        nestedLists.push(child);
      } else {
        inlineParts.push(child.text || '');
      }
    }
    const lineText = inlineParts.filter(Boolean).join(' ').trim();
    if (lineText) {
      lines.push(`${indent}${marker} ${lineText}`);
    }
    for (const nested of nestedLists) {
      const sub = formatPlainList(nested, depth + 1);
      if (sub) lines.push(sub);
    }
  }
  return lines.join('\n');
}

function formatPlainDefinitionList(dlNode) {
  const lines = [];
  let pendingTerm = '';
  for (const child of dlNode.children || []) {
    if (child.tag === 'dt') {
      if (pendingTerm) lines.push(`- ${pendingTerm}`);
      pendingTerm = child.text || '';
    } else if (child.tag === 'dd') {
      const def = child.text || '';
      if (pendingTerm) {
        lines.push(`- ${pendingTerm}: ${def}`);
        pendingTerm = '';
      } else if (def) {
        lines.push(`- ${def}`);
      }
    }
  }
  if (pendingTerm) lines.push(`- ${pendingTerm}`);
  return lines.join('\n');
}

function formatPlainTable(tableNode) {
  const lines = [];
  const collect = (container) => {
    for (const child of container.children || []) {
      if (child.tag === 'tr') {
        const row = (child.children || []).map((c) => c.text || '').join(' | ');
        if (row) lines.push(row);
      } else if (child.children) {
        collect(child);
      }
    }
  };
  collect(tableNode);
  return lines.join('\n');
}

function formatPlainForm(formNode) {
  const children = formNode.children || [];
  const legend = children.find((c) => c.tag === 'legend');
  const lines = [legend ? `Form: ${legend.text}` : 'Form:'];
  let pendingLabel = '';
  for (const child of children) {
    if (child.tag === 'legend') continue;
    if (child.tag === 'label') {
      pendingLabel = child.text || '';
      continue;
    }
    if (child.tag === 'button') {
      pendingLabel = '';
      lines.push(`- ${child.text || 'Submit'} button`);
      continue;
    }
    if (child.tag === 'input' || child.tag === 'select' || child.tag === 'textarea') {
      const label = pendingLabel || child._label || child.type || child.tag;
      pendingLabel = '';
      if (child.type === 'checkbox' || child.type === 'radio') {
        lines.push(`- [${child.value === 'checked' ? 'x' : ' '}] ${label}`);
      } else {
        lines.push(child.value ? `- ${label}: ${child.value}` : `- ${label}`);
      }
    }
  }
  return lines.join('\n');
}

function formatPlainImageLine(imgNode) {
  let label;
  if (imgNode.alt === null || imgNode.alt === undefined) {
    label = 'Image (missing alt)';
  } else if (imgNode.alt === '') {
    label = 'Image';
  } else {
    label = imgNode.alt;
  }
  return imgNode.src ? `- ${label}: ${imgNode.src}` : `- ${label}`;
}

function collectPlainNavLinks(node, out = [], seen = new Set()) {
  if (!node) return out;
  if (node.tag === 'a') {
    const key = `${node.text}|${node.href || ''}`;
    if (seen.has(key)) return out;
    seen.add(key);
    out.push(node.href ? `- ${node.text} (${node.href})` : `- ${node.text}`);
    return out;
  }
  for (const child of node.children || []) {
    collectPlainNavLinks(child, out, seen);
  }
  return out;
}

function renderPlainNodes(nodes, sections) {
  let i = 0;
  while (i < (nodes || []).length) {
    const node = nodes[i];

    if (node.tag === 'img') {
      const lines = [];
      while (i < nodes.length && nodes[i].tag === 'img') {
        lines.push(formatPlainImageLine(nodes[i]));
        i++;
      }
      sections.push(`Images:\n${lines.join('\n')}`);
      continue;
    }

    i++;

    if (node.tag === 'nav') {
      const links = collectPlainNavLinks(node);
      if (links.length > 0) sections.push(`Navigation:\n${links.join('\n')}`);
      continue;
    }

    if (node.tag === 'details') {
      const summary = node.children?.find((c) => c.tag === 'summary');
      const rest = (node.children || []).filter((c) => c.tag !== 'summary');
      const body = [];
      renderPlainNodes(rest, body);
      const header = summary ? `Details: ${summary.text}` : 'Details';
      sections.push(body.length > 0 ? `${header}\n${body.join('\n\n')}` : header);
      continue;
    }

    if (node.role === 'code-editor') {
      sections.push(`Code Editor${node.language ? ` (${node.language})` : ''}:\n${node.value ?? node.text ?? ''}`);
      continue;
    }

    if (node.tag === 'tab') {
      sections.push(node.active ? `${node.text} (active)` : node.text);
      continue;
    }

    if (
      node.tag === 'header' ||
      node.tag === 'main' ||
      node.tag === 'section' ||
      node.tag === 'article' ||
      node.tag === 'aside' ||
      node.tag === 'footer' ||
      node.tag === 'div' ||
      node.tag === 'fieldset' ||
      node.tag === 'dialog'
    ) {
      if (node.children && node.children.length > 0) {
        renderPlainNodes(node.children, sections);
      } else if (node.text) {
        sections.push(node.text);
      }
      continue;
    }

    if (node.tag === 'ul' || node.tag === 'ol') {
      const str = formatPlainList(node);
      if (str) sections.push(str);
      continue;
    }

    if (node.tag === 'dl') {
      const str = formatPlainDefinitionList(node);
      if (str) sections.push(str);
      continue;
    }

    if (node.tag === 'table') {
      const str = formatPlainTable(node);
      if (str) sections.push(str);
      continue;
    }

    if (node.tag === 'form') {
      sections.push(formatPlainForm(node));
      continue;
    }

    if (node.tag === 'button') {
      sections.push(`Button: ${node.text}${node.disabled ? ' (disabled)' : ''}`);
      continue;
    }

    if (node.tag === 'pre') {
      sections.push(`Code:\n${node.text}`);
      continue;
    }

    if (node.tag === 'blockquote') {
      sections.push(`"${node.text}"`);
      continue;
    }

    if (node.tag === 'a') {
      sections.push(node.href ? `${node.text} (${node.href})` : node.text);
      continue;
    }

    if (node.text) {
      sections.push(node.text);
    }
  }
}

function formatSmartPlainAction(item) {
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return '';
  const tags = [];
  if (item.active) tags.push('active');
  if (item.disabled) tags.push('disabled');
  if (item.state) tags.push(item.state);
  const label = item.label || item.name || item.text || '';
  return tags.length > 0 ? `${label} (${tags.join(', ')})` : label;
}

function renderSmartPlainLayout(items, sections) {
  for (const item of items || []) {
    if (!item) continue;
    switch (item.type) {
      case 'toolbar':
        if (item.items?.length) sections.push(`Toolbar: ${item.items.map(formatSmartPlainAction).join(' | ')}`);
        break;
      case 'editor':
      case 'code-editor': {
        const lines = [item.language ? `Editor (${item.language}):` : 'Editor:'];
        if (item.files?.length) {
          lines.push(
            `Files: ${item.files.map((f) => (typeof f === 'string' ? f : f.active ? `${f.name} (active)` : f.name)).join(', ')}`
          );
        }
        if (item.content) lines.push(item.content);
        sections.push(lines.join('\n'));
        break;
      }
      case 'file-tabs':
        sections.push(
          `Files: ${(item.files || []).map((f) => (f === item.active ? `${f} (active)` : f)).join(', ')}`
        );
        break;
      case 'preview': {
        const lines = ['Preview:'];
        if (item.address) lines.push(`Address: ${item.address}`);
        if (item.actions?.length) lines.push(`Actions: ${item.actions.map(formatSmartPlainAction).join(' | ')}`);
        sections.push(lines.join('\n'));
        break;
      }
      case 'console': {
        const lines = ['Console:'];
        if (item.status) lines.push(`Status: ${item.status}`);
        if (item.actions?.length) lines.push(`Actions: ${item.actions.map(formatSmartPlainAction).join(' | ')}`);
        sections.push(lines.join('\n'));
        break;
      }
      case 'settings':
        if (item.theme) sections.push(`Settings: Theme ${item.theme}`);
        break;
      case 'navigation':
        if (item.items?.length) sections.push(`Navigation: ${item.items.map(formatSmartPlainAction).join(' | ')}`);
        break;
      case 'link_group':
        if (item.items?.length) {
          const prefix = item.label ? `${item.label} ` : '';
          sections.push(`${prefix}${item.items.map(formatSmartPlainAction).join(' | ')}`);
        }
        break;
      case 'search_interface': {
        const lines = ['Search:'];
        if (item.input) {
          lines.push(`Input: ${item.input.element}${item.input.value ? ` = ${item.input.value}` : ''}`);
        }
        if (item.actions?.length) {
          lines.push(`Actions: ${item.actions.map(formatSmartPlainAction).join(' | ')}`);
        }
        sections.push(lines.join('\n'));
        break;
      }
      case 'section':
      case 'article':
      case 'sidebar':
      case 'modal': {
        const inner = [];
        if (item.heading) inner.push(item.heading);
        else if (item.type === 'modal') inner.push(item.title ? `Modal: ${item.title}` : 'Modal:');
        renderSmartPlainLayout(item.items || [], inner);
        if (inner.length) sections.push(inner.join('\n\n'));
        break;
      }
      case 'table': {
        const lines = [];
        if (item.headers?.length) lines.push(item.headers.join(' | '));
        for (const r of item.rows || []) lines.push(r.join(' | '));
        if (lines.length) sections.push(lines.join('\n'));
        break;
      }
      case 'form': {
        const lines = [item.name ? `Form: ${item.name}` : 'Form:'];
        for (const f of item.fields || []) {
          lines.push(f.value ? `- ${f.label}: ${f.value}` : `- ${f.label}`);
        }
        if (item.actions?.length) lines.push(`Actions: ${item.actions.map(formatSmartPlainAction).join(', ')}`);
        sections.push(lines.join('\n'));
        break;
      }
      case 'button':
        sections.push(`Button: ${item.label}${item.disabled ? ' (disabled)' : ''}`);
        break;
      case 'code':
        sections.push(`Code:\n${item.content}`);
        break;
      case 'quote':
        sections.push(`"${item.text}"`);
        break;
      case 'card_list':
        for (const card of item.items || []) {
          const inner = [];
          inner.push(card.href ? `${card.title} (${card.href})` : card.title);
          renderSmartPlainLayout(card.items || [], inner);
          sections.push(inner.join('\n'));
        }
        break;
      case 'label':
        if (item.text) sections.push(item.text);
        break;
      default:
        if (item.text) sections.push(item.text);
        break;
    }
  }
}

/**
 * Convert filtered Semantic Tree IR or Smart Layout into compact Plain Text.
 * @param {object} docIr
 * @returns {string}
 */
export function formatPlainText(docIr) {
  if (Array.isArray(docIr?.layout)) {
    const sections = [];
    const meta = docIr.metadata || {};
    if (docIr.includeMetadata !== false) {
      const metaLines = [];
      if (meta.title) metaLines.push(`Title: ${meta.title}`);
      if (meta.url) metaLines.push(`URL: ${meta.url}`);
      if (metaLines.length) sections.push(metaLines.join('\n'));
    }
    if (docIr.warnings?.length) sections.push(`Warnings: ${docIr.warnings.join(' ')}`);
    renderSmartPlainLayout(docIr.layout, sections);
    return sections.filter(Boolean).join('\n\n').trim();
  }

  const sections = [];
  const page = docIr?.page || {};

  if (docIr?.includeMetadata !== false) {
    const metaLines = [];
    if (page.title) metaLines.push(`Title: ${page.title}`);
    if (page.url) metaLines.push(`URL: ${page.url}`);
    if (page.description) metaLines.push(`Description: ${page.description}`);
    if (metaLines.length > 0) sections.push(metaLines.join('\n'));
  }

  renderPlainNodes(docIr?.content || [], sections);
  return sections.filter(Boolean).join('\n\n').trim();
}
