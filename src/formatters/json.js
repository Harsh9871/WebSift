/**
 * Format a filtered Semantic Tree IR or Smart Layout document into clean JSON.
 */

function stripInternalFields(node) {
  if (!node || typeof node !== 'object') return null;

  const out = { tag: node.tag };

  if (node.role) out.role = node.role;
  if (node.language) out.language = node.language;
  if (node['aria-label']) out['aria-label'] = node['aria-label'];
  if (node.title) out.title = node.title;
  if (node.type) out.type = node.type;
  if (node.placeholder) out.placeholder = node.placeholder;
  if (node.active) out.active = true;
  if (node.disabled) out.disabled = true;
  if (node.readonly) out.readonly = true;
  if (node.required) out.required = true;
  if (node.invalid) out.invalid = true;
  if (node.collapsed) out.collapsed = true;
  if (node.inaccessible) out.inaccessible = true;
  if (node.reason) out.reason = node.reason;
  if (node.unloaded) out.unloaded = true;

  if (Array.isArray(node.children) && node.children.length > 0) {
    out.children = node.children.map(stripInternalFields).filter(Boolean);
  }

  if (node.tag === 'img') {
    if (node.src) out.src = node.src;
    out.alt = node.alt === undefined ? null : node.alt;
    if (node.caption) out.caption = node.caption;
    return out;
  }

  if (node.tag === 'input' || node.tag === 'select' || node.tag === 'textarea') {
    out.value = node.value ?? '';
    return out;
  }

  const hasChildren = Array.isArray(out.children) && out.children.length > 0;
  if (node.text !== undefined && !hasChildren) {
    out.text = node.text;
  }
  if (node.href !== undefined) {
    out.href = node.href;
  }

  return out;
}

function formatSmartLayoutJson(docIr) {
  const meta = docIr.metadata || {};
  const payload = {
    version: docIr.version || '1.0',
    mode: docIr.mode || 'smart'
  };

  if (docIr.includeMetadata !== false) {
    payload.metadata = {
      title: meta.title || '',
      url: meta.url || '',
      ...(meta.language ? { language: meta.language } : {}),
      ...(meta.viewport ? { viewport: meta.viewport } : {}),
      ...(meta.description ? { description: meta.description } : {})
    };
  }

  if (Array.isArray(docIr.warnings) && docIr.warnings.length > 0) {
    payload.warnings = docIr.warnings;
  }

  payload.layout = docIr.layout || [];
  return docIr.compactJson ? JSON.stringify(payload) : JSON.stringify(payload, null, 2);
}

/**
 * Convert filtered IR or Smart Layout into structured JSON string.
 * @param {object} docIr
 * @returns {string}
 */
export function formatJson(docIr) {
  if (Array.isArray(docIr?.layout)) {
    return formatSmartLayoutJson(docIr);
  }

  const payload = {};

  if (docIr?.includeMetadata !== false && docIr?.page) {
    const p = docIr.page;
    payload.page = {
      title: p.title || '',
      language: p.language || '',
      url: p.url || '',
      ...(p.viewport ? { viewport: p.viewport } : {}),
      ...(p.description ? { description: p.description } : {}),
      ...(p.warnings && p.warnings.length > 0 ? { warnings: p.warnings } : {})
    };
  }

  payload.content = (docIr?.content || []).map(stripInternalFields).filter(Boolean);
  return docIr?.compactJson ? JSON.stringify(payload) : JSON.stringify(payload, null, 2);
}
