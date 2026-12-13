/**
 * Format a filtered Semantic Tree IR document into clean, AI-readable Markdown.
 */

function escapeTableCell(value) {
  return String(value || '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function formatCode(preNode) {
  const code = preNode.text || '';
  const matches = code.match(/`{3,}/g) || [];
  const maxRun = matches.reduce((max, m) => Math.max(max, m.length), 2);
  const fence = '`'.repeat(maxRun + 1);
  const lang = preNode._language || '';
  return `**Code**\n${fence}${lang}\n${code}\n${fence}`;
}

function formatList(listNode, depth = 0) {
  const ordered = listNode.tag === 'ol';
  const indent = '  '.repeat(depth);
  const lines = [];
  const items = listNode.children || [];

  for (let i = 0; i < items.length; i++) {
    const li = items[i];
    const marker = ordered ? `${i + 1}.` : '-';

    if (!li.children || li.children.length === 0) {
      lines.push(`${indent}${marker} ${li._markdown || li.text || ''}`.trimEnd());
      continue;
    }

    const inlineParts = [];
    const nestedLists = [];
    for (const child of li.children) {
      if (child.tag === 'ul' || child.tag === 'ol') {
        nestedLists.push(child);
      } else if (child.tag === 'a') {
        inlineParts.push(child.href ? `[${child.text}](${child.href})` : child.text);
      } else {
        inlineParts.push(child._markdown || child.text || '');
      }
    }
    const lineText = inlineParts.filter(Boolean).join(' ').trim();
    if (lineText) {
      lines.push(`${indent}${marker} ${lineText}`);
    }
    for (const nested of nestedLists) {
      const sub = formatList(nested, depth + 1);
      if (sub) lines.push(sub);
    }
  }

  return lines.join('\n');
}

function formatDefinitionList(dlNode) {
  const lines = [];
  let pendingTerm = '';
  for (const child of dlNode.children || []) {
    if (child.tag === 'dt') {
      if (pendingTerm) lines.push(`- **${pendingTerm}**`);
      pendingTerm = child._markdown || child.text || '';
    } else if (child.tag === 'dd') {
      const def = child._markdown || child.text || '';
      if (pendingTerm) {
        lines.push(`- **${pendingTerm}:** ${def}`);
        pendingTerm = '';
      } else if (def) {
        lines.push(`- ${def}`);
      }
    }
  }
  if (pendingTerm) lines.push(`- **${pendingTerm}**`);
  return lines.join('\n');
}

function formatTable(tableNode) {
  let headers = [];
  const bodyRows = [];

  const collectRows = (container, isHead) => {
    for (const child of container.children || []) {
      if (child.tag === 'tr') {
        const cells = (child.children || []).map((c) => c.text || '');
        const allTh = (child.children || []).every((c) => c.tag === 'th');
        if (headers.length === 0 && (isHead || allTh)) {
          headers = cells;
        } else {
          bodyRows.push(cells);
        }
      } else if (child.tag === 'thead') {
        collectRows(child, true);
      } else if (child.tag === 'tbody' || child.tag === 'tfoot') {
        collectRows(child, false);
      }
    }
  };

  collectRows(tableNode, false);

  const colCount = Math.max(headers.length, ...bodyRows.map((r) => r.length), 0);
  if (colCount === 0) return '';

  const formatRow = (row) => {
    const padded = [];
    for (let i = 0; i < colCount; i++) {
      padded.push(escapeTableCell(row[i] || ''));
    }
    return `| ${padded.join(' | ')} |`;
  };

  const lines = [];
  if (headers.length > 0) {
    lines.push(formatRow(headers));
  } else {
    lines.push(`| ${Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`).join(' | ')} |`);
  }
  lines.push(`|${Array(colCount).fill('---').join('|')}|`);
  for (const r of bodyRows) {
    lines.push(formatRow(r));
  }
  return lines.join('\n');
}

function formatImageLine(imgNode) {
  let label;
  if (imgNode.alt === null || imgNode.alt === undefined) {
    label = 'Image (missing alt)';
  } else if (imgNode.alt === '') {
    label = 'Image';
  } else {
    label = imgNode.alt;
  }
  const suffix = imgNode.src ? `: \`${imgNode.src}\`` : '';
  return `- ${label}${suffix}`;
}

function formatForm(formNode) {
  const children = formNode.children || [];
  const legendNode = children.find((c) => c.tag === 'legend');
  const lines = [legendNode ? `**Form: ${legendNode.text}**` : '**Form**'];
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
      const reqSuffix = child.required || child._required ? ' *(required)*' : '';

      if (child.type === 'checkbox' || child.type === 'radio') {
        const mark = child.value === 'checked' ? 'x' : ' ';
        lines.push(`- [${mark}] ${label}${reqSuffix}`);
      } else if (child._sensitive || child.type === 'password') {
        lines.push(`- ${label}: ${child.value || '[REDACTED]'}${reqSuffix}`);
      } else if (child.value) {
        lines.push(`- ${label}: \`${child.value}\`${reqSuffix}`);
      } else {
        lines.push(`- ${label} (${child.type || child.tag})${reqSuffix}`);
      }
    }
  }
  return lines.join('\n');
}

function collectNavLinks(node, out = [], seen = new Set()) {
  if (!node) return out;
  if (node.tag === 'a') {
    const key = `${node.text}|${node.href || ''}`;
    if (seen.has(key)) return out;
    seen.add(key);
    const currentTag = node._current || node._active ? ' *(current)*' : '';
    out.push((node.href ? `- [${node.text}](${node.href})` : `- ${node.text}`) + currentTag);
    return out;
  }
  for (const child of node.children || []) {
    collectNavLinks(child, out, seen);
  }
  return out;
}

function formatButtonLine(node) {
  const states = [];
  if (node.disabled) states.push('disabled');
  if (node._state) states.push(node._state);
  const stateStr = states.length > 0 ? ` (${states.join(', ')})` : '';
  return `**Button:** ${node.text}${stateStr}`;
}

function renderNodes(nodes, sections) {
  let i = 0;
  while (i < (nodes || []).length) {
    const node = nodes[i];

    // Group consecutive images under **Images**
    if (node.tag === 'img') {
      const imgLines = [];
      while (i < nodes.length && nodes[i].tag === 'img') {
        imgLines.push(formatImageLine(nodes[i]));
        i++;
      }
      sections.push(`**Images**\n${imgLines.join('\n')}`);
      continue;
    }

    i++;

    if (node.tag === 'nav') {
      const navLinks = collectNavLinks(node);
      if (navLinks.length > 0) {
        sections.push(`**Navigation**\n${navLinks.join('\n')}`);
      }
      continue;
    }

    if (node.tag === 'header') {
      const hasNavOnly = (node.children || []).every((c) => c.tag === 'nav');
      if (hasNavOnly) {
        const navLinks = collectNavLinks(node);
        if (navLinks.length > 0) {
          sections.push(`**Navigation**\n${navLinks.join('\n')}`);
          sections.push('---');
        }
      } else {
        renderNodes(node.children || [], sections);
        sections.push('---');
      }
      continue;
    }

    if (node.tag === 'footer') {
      const footerSections = [];
      if (node.children && node.children.length > 0) {
        renderNodes(node.children, footerSections);
      } else if (node._markdown || node.text) {
        footerSections.push(node._markdown || node.text);
      }
      if (footerSections.length > 0) {
        sections.push('---');
        sections.push(...footerSections);
      }
      continue;
    }

    if (node.tag === 'aside') {
      const asideSections = [];
      if (node.children && node.children.length > 0) {
        renderNodes(node.children, asideSections);
      } else if (node._markdown || node.text) {
        asideSections.push(node._markdown || node.text);
      }
      if (asideSections.length > 0) {
        sections.push(`**Sidebar**\n\n${asideSections.join('\n\n')}`);
      }
      continue;
    }

    if (node.tag === 'details') {
      const summary = node.children?.find((c) => c.tag === 'summary');
      const rest = (node.children || []).filter((c) => c.tag !== 'summary');
      const bodySections = [];
      renderNodes(rest, bodySections);
      const header = summary
        ? `**Details: ${summary._markdown || summary.text}**${node._collapsed ? ' *(collapsed)*' : ''}`
        : '**Details**';
      sections.push(bodySections.length > 0 ? `${header}\n\n${bodySections.join('\n\n')}` : header);
      continue;
    }

    if (node.role === 'code-editor') {
      sections.push(formatCode({ text: node.value ?? node.text ?? '', _language: node.language || '' }));
      continue;
    }

    if (node.tag === 'tab') {
      sections.push(node.active ? `\`${node.text}\` *(active)*` : `\`${node.text}\``);
      continue;
    }

    if (node.tag === 'main' || node.tag === 'section' || node.tag === 'article' || node.tag === 'div' || node.tag === 'fieldset' || node.tag === 'dialog') {
      if (node._markdown && Array.isArray(node.children) && node.children.every((c) => c.tag !== 'p' && c.tag !== 'div' && c.tag !== 'section' && c.tag !== 'article' && c.tag !== 'ul' && c.tag !== 'ol' && c.tag !== 'table' && c.tag !== 'form')) {
        sections.push(node._markdown);
        continue;
      }
      const subSections = [];
      if (node.children && node.children.length > 0) {
        renderNodes(node.children, subSections);
      } else if (node._markdown || node.text) {
        subSections.push(node._markdown || node.text);
      }
      if (subSections.length > 0) {
        if (node._role === 'alert' || node._role === 'status') {
          const prefix = node._role === 'alert' ? '**Alert:** ' : '**Status:** ';
          subSections[0] = `${prefix}${subSections[0]}`;
        }
        sections.push(...subSections);
      }
      continue;
    }

    if (/^h([1-6])$/.test(node.tag)) {
      const level = Number(node.tag[1]);
      sections.push(`${'#'.repeat(level)} ${node._markdown || node.text}`);
      continue;
    }

    if (node.tag === 'p') {
      const text = node._markdown || node.text;
      sections.push(node._role === 'alert' ? `**Alert:** ${text}` : node._role === 'status' ? `**Status:** ${text}` : text);
      continue;
    }

    if (node.tag === 'blockquote') {
      const quoted = (node._markdown || node.text || '')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
      sections.push(quoted);
      continue;
    }

    if (node.tag === 'ul' || node.tag === 'ol') {
      const listStr = formatList(node);
      if (listStr) sections.push(listStr);
      continue;
    }

    if (node.tag === 'dl') {
      const dlStr = formatDefinitionList(node);
      if (dlStr) sections.push(dlStr);
      continue;
    }

    if (node.tag === 'table') {
      const tableStr = formatTable(node);
      if (tableStr) sections.push(tableStr);
      continue;
    }

    if (node.tag === 'form') {
      sections.push(formatForm(node));
      continue;
    }

    if (node.tag === 'button') {
      sections.push(formatButtonLine(node));
      continue;
    }

    if (node.tag === 'pre') {
      sections.push(formatCode(node));
      continue;
    }

    if (node.tag === 'a') {
      sections.push(node.href ? `[${node.text}](${node.href})` : node.text);
      continue;
    }

    if (node.tag === 'input' || node.tag === 'select' || node.tag === 'textarea') {
      const label = node._label || node.type || node.tag;
      sections.push(node.value ? `- ${label}: \`${node.value}\`` : `- ${label}`);
      continue;
    }

    if (node._markdown || node.text) {
      sections.push(node._markdown || node.text);
    }
  }
}

function formatSmartAction(item) {
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return '';
  const tags = [];
  if (item.active) tags.push('active');
  if (item.disabled) tags.push('disabled');
  if (item.state) tags.push(item.state);
  const label = item.label || item.name || item.text || '';
  return tags.length > 0 ? `${label} *(${tags.join(', ')})*` : label;
}

function renderSmartLayout(items, sections) {
  for (const item of items || []) {
    if (!item) continue;
    switch (item.type) {
      case 'toolbar':
        if (item.items?.length) {
          sections.push(`**Toolbar:** ${item.items.map(formatSmartAction).join(' · ')}`);
        }
        break;
      case 'editor': {
        const lang = item.language || '';
        const header = lang ? `## Editor (\`${lang}\`)` : '## Editor';
        const lines = [header];
        if (item.files?.length) {
          const fileList = item.files
            .map((f) =>
              typeof f === 'string'
                ? `\`${f}\``
                : f.active
                  ? `\`${f.name}\` *(active)*`
                  : `\`${f.name}\``
            )
            .join(', ');
          lines.push(`**Files:** ${fileList}`);
        }
        if (item.content) {
          lines.push('', `\`\`\`${lang}\n${item.content}\n\`\`\``);
        }
        sections.push(lines.join('\n'));
        break;
      }
      case 'code-editor': {
        const lang = item.language || '';
        const header = lang ? `## Code Editor (\`${lang}\`)` : '## Code Editor';
        sections.push(`${header}\n\`\`\`${lang}\n${item.content || ''}\n\`\`\``);
        break;
      }
      case 'file-tabs': {
        const fileList = (item.files || [])
          .map((f) => (f === item.active ? `\`${f}\` *(active)*` : `\`${f}\``))
          .join(', ');
        if (fileList) sections.push(`**Files:** ${fileList}`);
        break;
      }
      case 'tabs': {
        const tabList = (item.items || []).map(formatSmartAction).join(' · ');
        if (tabList) sections.push(`**Tabs:** ${tabList}`);
        break;
      }
      case 'preview': {
        const lines = ['## Preview'];
        if (item.address) lines.push(`- **Address:** \`${item.address}\``);
        if (item.actions?.length) {
          lines.push(`- **Actions:** ${item.actions.map(formatSmartAction).join(' · ')}`);
        }
        if (item.content?.length) {
          const inner = [];
          renderSmartLayout(item.content, inner);
          if (inner.length) lines.push('', ...inner);
        }
        sections.push(lines.join('\n'));
        break;
      }
      case 'console': {
        const lines = ['## Console'];
        if (item.status) lines.push(`- **Status:** ${item.status}`);
        if (item.actions?.length) {
          lines.push(`- **Actions:** ${item.actions.map(formatSmartAction).join(' · ')}`);
        }
        sections.push(lines.join('\n'));
        break;
      }
      case 'settings':
        if (item.theme) {
          sections.push(`**Settings:** Theme: ${item.theme}`);
        } else if (item.items?.length) {
          sections.push(`**Settings:** ${item.items.map(formatSmartAction).join(' · ')}`);
        }
        break;
      case 'navigation':
        if (item.items?.length) {
          sections.push(`**Navigation:** ${item.items.map(formatSmartAction).join(' · ')}`);
        }
        break;
      case 'link_group':
        if (item.items?.length) {
          const prefix = item.label ? `**${item.label}** ` : '';
          sections.push(`${prefix}${item.items.map(formatSmartAction).join(' · ')}`);
        }
        break;
      case 'search_interface': {
        const lines = ['## Search'];
        if (item.input) {
          const hint = item.input.placeholder ? ` (${item.input.placeholder})` : '';
          const val = item.input.value ? `: \`${item.input.value}\`` : '';
          lines.push(`- **Input:** ${item.input.element}${hint}${val}`);
        }
        if (item.actions?.length) {
          lines.push(`- **Actions:** ${item.actions.map(formatSmartAction).join(' · ')}`);
        }
        sections.push(lines.join('\n'));
        break;
      }
      case 'section':
      case 'article':
      case 'sidebar':
      case 'modal': {
        const inner = [];
        if (item.type === 'sidebar') inner.push('**Sidebar**');
        else if (item.type === 'modal') inner.push(item.title ? `## Modal: ${item.title}` : '## Modal');
        else if (item.heading) inner.push(`## ${item.heading}`);
        renderSmartLayout(item.items || [], inner);
        if (inner.length) sections.push(inner.join('\n\n'));
        break;
      }
      case 'heading':
        sections.push(`${'#'.repeat(Math.min(6, Math.max(1, item.level || 2)))} ${item.text}`);
        break;
      case 'paragraph':
        sections.push(item.role ? `**${item.role === 'alert' ? 'Alert' : 'Status'}:** ${item.text}` : item.text);
        break;
      case 'quote':
        sections.push(`> ${item.text}`);
        break;
      case 'code':
        sections.push(formatCode({ text: item.content, _language: item.language }));
        break;
      case 'table':
        sections.push(
          formatTable({
            children: [
              ...(item.headers?.length
                ? [{ tag: 'thead', children: [{ tag: 'tr', children: item.headers.map((h) => ({ tag: 'th', text: h })) }] }]
                : []),
              {
                tag: 'tbody',
                children: (item.rows || []).map((r) => ({ tag: 'tr', children: r.map((c) => ({ tag: 'td', text: c })) }))
              }
            ]
          })
        );
        break;
      case 'list': {
        const renderSmartList = (arr, depth = 0) =>
          (arr || [])
            .map((entry, idx) => {
              const marker = item.ordered ? `${idx + 1}.` : '-';
              const pad = '  '.repeat(depth);
              if (typeof entry === 'string') return `${pad}${marker} ${entry}`;
              const lines = [`${pad}${marker} ${entry.text || ''}`];
              if (entry.children?.length) lines.push(renderSmartList(entry.children, depth + 1));
              return lines.join('\n');
            })
            .join('\n');
        if (item.items?.length) sections.push(renderSmartList(item.items));
        break;
      }
      case 'definition-list':
        sections.push(
          (item.items || [])
            .map((d) => (d.term ? `- **${d.term}:** ${d.definition}` : `- ${d.definition}`))
            .join('\n')
        );
        break;
      case 'details': {
        const inner = [];
        renderSmartLayout(item.content || [], inner);
        const hdr = `**Details: ${item.summary || 'Details'}**${item.collapsed ? ' *(collapsed)*' : ''}`;
        sections.push(inner.length ? `${hdr}\n\n${inner.join('\n\n')}` : hdr);
        break;
      }
      case 'form': {
        const lines = [item.name ? `**Form: ${item.name}**` : '**Form**'];
        for (const f of item.fields || []) {
          const flags = [];
          if (f.required) flags.push('required');
          if (f.readonly) flags.push('readonly');
          if (f.disabled) flags.push('disabled');
          if (f.invalid) flags.push('invalid');
          const flagStr = flags.length ? ` *(${flags.join(', ')})*` : '';
          lines.push(f.value ? `- ${f.label} (${f.type}): \`${f.value}\`${flagStr}` : `- ${f.label} (${f.type})${flagStr}`);
        }
        if (item.actions?.length) {
          lines.push(`- Actions: ${item.actions.map(formatSmartAction).join(' · ')}`);
        }
        sections.push(lines.join('\n'));
        break;
      }
      case 'button':
        sections.push(formatButtonLine({ text: item.label, disabled: item.disabled, _state: item.state }));
        break;
      case 'image':
        sections.push(formatImageLine(item));
        break;
      case 'link':
        sections.push(item.href ? `[${item.text}](${item.href})` : item.text);
        break;
      case 'footer':
        sections.push(`---\n\n${item.text}`);
        break;
      case 'card_list':
        for (const card of item.items || []) {
          const inner = [];
          const hdr = card.href ? `### [${card.title}](${card.href})` : `### ${card.title}`;
          inner.push(hdr);
          renderSmartLayout(card.items || [], inner);
          sections.push(inner.join('\n\n'));
        }
        break;
      case 'label':
        if (item.text) sections.push(item.text);
        break;
      case 'text':
        if (item.text) sections.push(item.text);
        break;
      default:
        break;
    }
  }
}

function formatSmartLayoutMarkdown(docIr) {
  const sections = [];
  const meta = docIr.metadata || {};

  if (docIr.includeMetadata !== false) {
    const metaLines = [];
    if (meta.title) metaLines.push(`# ${meta.title}`);
    if (meta.url) metaLines.push(`> Source: ${meta.url}`);
    if (metaLines.length) sections.push(metaLines.join('\n'));
  }

  if (docIr.warnings?.length) {
    sections.push(`> **Warnings:** ${docIr.warnings.join(' ')}`);
  }

  renderSmartLayout(docIr.layout || [], sections);
  return sections.filter(Boolean).join('\n\n').trim();
}

/**
 * Convert filtered Semantic Tree IR or Smart Layout into clean Markdown string.
 * @param {object} docIr
 * @returns {string}
 */
export function formatMarkdown(docIr) {
  if (Array.isArray(docIr?.layout)) {
    return formatSmartLayoutMarkdown(docIr);
  }

  const sections = [];
  const page = docIr?.page || {};

  if (docIr?.includeMetadata !== false && page.title) {
    sections.push(`# ${page.title}`);
  }

  renderNodes(docIr?.content || [], sections);

  const cleaned = [];
  for (const s of sections) {
    if (!s) continue;
    if (s === '---' && (cleaned.length === 0 || cleaned[cleaned.length - 1] === '---')) {
      continue;
    }
    cleaned.push(s);
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '---') {
    cleaned.pop();
  }

  return cleaned.join('\n\n').trim();
}
