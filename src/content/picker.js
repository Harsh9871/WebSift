import { copyToClipboard } from '../utils/clipboard.js';

let activeCleanup = null;
let activeToastCleanup = null;

function describeElement(el) {
  if (!el || el.nodeType !== 1) return '';
  let desc = el.tagName.toLowerCase();
  if (el.id) desc += `#${el.id}`;
  const cls = typeof el.className === 'string'
    ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
    : '';
  if (cls) desc += `.${cls}`;
  const rect = el.getBoundingClientRect();
  return `${desc} (${Math.round(rect.width)}×${Math.round(rect.height)})`;
}

/**
 * Cancel any active element picker session.
 */
export function cancelElementPicker() {
  if (typeof activeCleanup === 'function') {
    activeCleanup();
    activeCleanup = null;
  }
}

/**
 * Launch an interactive Shadow-DOM-isolated element picker on the page.
 * Supports mouse hover, ArrowUp/ArrowDown parent/child navigation, Click/Enter to pick, Esc to cancel.
 * @param {{ onPick: (el: Element) => void, onCancel?: () => void }} callbacks
 */
export function startElementPicker({ onPick, onCancel }) {
  cancelElementPicker();

  const host = document.createElement('div');
  host.setAttribute('data-websift-ui', 'true');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .highlight {
        position: fixed;
        pointer-events: none;
        border: 2px solid #14b8a6;
        background: rgba(20, 184, 166, 0.12);
        border-radius: 4px;
        box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.35);
        transition: all 60ms ease-out;
        display: none;
      }
      .tag-badge {
        position: fixed;
        pointer-events: none;
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #14b8a6;
        font-size: 11px;
        font-weight: 600;
        padding: 3px 7px;
        border-radius: 4px;
        white-space: nowrap;
        max-width: 340px;
        overflow: hidden;
        text-overflow: ellipsis;
        display: none;
      }
      .hud {
        position: fixed;
        top: 14px;
        left: 50%;
        transform: translateX(-50%);
        pointer-events: auto;
        background: rgba(15, 23, 42, 0.95);
        color: #f8fafc;
        border: 1px solid rgba(148, 163, 184, 0.3);
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.35);
        border-radius: 999px;
        padding: 7px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12px;
      }
      .hud strong { color: #5eead4; font-weight: 600; }
      .hud kbd {
        background: rgba(255, 255, 255, 0.12);
        border-radius: 4px;
        padding: 1px 5px;
        font-size: 11px;
        font-family: inherit;
      }
      .cancel-btn {
        background: rgba(248, 113, 113, 0.16);
        color: #fca5a5;
        border: 1px solid rgba(248, 113, 113, 0.35);
        border-radius: 999px;
        padding: 2px 9px;
        font-size: 11px;
        cursor: pointer;
      }
      .cancel-btn:hover { background: rgba(248, 113, 113, 0.28); }
    </style>
    <div class="highlight" id="hl"></div>
    <div class="tag-badge" id="badge"></div>
    <div class="hud" id="hud">
      <strong>WebSift Picker</strong>
      <span>Click to extract</span>
      <span><kbd>↑</kbd>/<kbd>↓</kbd> parent/child</span>
      <span><kbd>Esc</kbd> cancel</span>
      <button class="cancel-btn" id="cancelBtn" type="button">Cancel</button>
    </div>
  `;

  document.documentElement.appendChild(host);

  const hl = shadow.getElementById('hl');
  const badge = shadow.getElementById('badge');
  const hud = shadow.getElementById('hud');
  const cancelBtn = shadow.getElementById('cancelBtn');

  let currentTarget = null;
  let childHistory = [];

  function renderHighlight(el) {
    if (!el || el === document.documentElement || el.hasAttribute?.('data-websift-ui')) {
      hl.style.display = 'none';
      badge.style.display = 'none';
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      hl.style.display = 'none';
      badge.style.display = 'none';
      return;
    }
    hl.style.display = 'block';
    hl.style.top = `${rect.top}px`;
    hl.style.left = `${rect.left}px`;
    hl.style.width = `${rect.width}px`;
    hl.style.height = `${rect.height}px`;

    badge.textContent = describeElement(el);
    badge.style.display = 'block';
    const badgeTop = rect.top > 28 ? rect.top - 24 : rect.bottom + 4;
    badge.style.top = `${Math.max(4, Math.min(window.innerHeight - 26, badgeTop))}px`;
    badge.style.left = `${Math.max(4, Math.min(window.innerWidth - 220, rect.left))}px`;
  }

  function onMouseMove(e) {
    const path = e.composedPath?.() || [];
    if (path.includes(hud)) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target === host || target.hasAttribute?.('data-websift-ui')) return;
    if (target !== currentTarget) {
      currentTarget = target;
      childHistory = [];
      renderHighlight(currentTarget);
    }
  }

  function onClick(e) {
    const path = e.composedPath?.() || [];
    if (path.includes(cancelBtn)) {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      onCancel?.();
      return;
    }
    if (path.includes(hud)) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const picked = currentTarget;
    cleanup();
    if (picked) {
      onPick(picked);
    } else {
      onCancel?.();
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      onCancel?.();
      return;
    }
    if (e.key === 'ArrowUp' && currentTarget?.parentElement && currentTarget.parentElement !== document.documentElement) {
      e.preventDefault();
      e.stopPropagation();
      childHistory.push(currentTarget);
      currentTarget = currentTarget.parentElement;
      renderHighlight(currentTarget);
      return;
    }
    if (e.key === 'ArrowDown' && childHistory.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      currentTarget = childHistory.pop();
      renderHighlight(currentTarget);
      return;
    }
    if (e.key === 'Enter' && currentTarget) {
      e.preventDefault();
      e.stopPropagation();
      const picked = currentTarget;
      cleanup();
      onPick(picked);
    }
  }

  function onViewportChange() {
    if (currentTarget) renderHighlight(currentTarget);
  }

  function cleanup() {
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', onViewportChange, true);
    window.removeEventListener('resize', onViewportChange, true);
    host.remove();
    activeCleanup = null;
  }

  activeCleanup = cleanup;
  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange, true);
}

/**
 * Display a compact Shadow-DOM toast with instant Copy actions after extraction.
 * @param {{ title?: string, stats: object, markdownText: string, jsonText: string }} payload
 */
export function showResultToast({ title, stats, markdownText, jsonText }) {
  if (typeof activeToastCleanup === 'function') {
    activeToastCleanup();
  }

  const host = document.createElement('div');
  host.setAttribute('data-websift-ui', 'true');
  host.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .toast {
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid rgba(20, 184, 166, 0.55);
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.4);
        border-radius: 10px;
        padding: 12px 14px;
        min-width: 280px;
        max-width: 360px;
        font-size: 12px;
      }
      .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .brand { font-weight: 600; color: #5eead4; }
      .close {
        background: none; border: none; color: #94a3b8; cursor: pointer;
        font-size: 15px; line-height: 1; padding: 0 4px;
      }
      .close:hover { color: #f8fafc; }
      .meta { color: #cbd5e1; margin-bottom: 10px; }
      .actions { display: flex; gap: 8px; }
      .btn {
        flex: 1;
        border-radius: 6px;
        padding: 6px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: #1e293b;
        color: #f8fafc;
      }
      .btn.primary { background: #0d9488; border-color: #14b8a6; color: #ffffff; }
      .btn:hover { filter: brightness(1.1); }
    </style>
    <div class="toast" id="toast">
      <div class="top">
        <span class="brand">${title || 'WebSift Extracted'}</span>
        <button class="close" id="closeBtn" type="button" aria-label="Close">×</button>
      </div>
      <div class="meta">~${stats.estimatedTokens} tokens · ${stats.words} words · ${stats.elementCount} blocks</div>
      <div class="actions">
        <button class="btn primary" id="copyMd" type="button">Copy Markdown</button>
        <button class="btn" id="copyJson" type="button">Copy JSON</button>
      </div>
    </div>
  `;

  document.documentElement.appendChild(host);

  const toast = shadow.getElementById('toast');
  const closeBtn = shadow.getElementById('closeBtn');
  const copyMd = shadow.getElementById('copyMd');
  const copyJson = shadow.getElementById('copyJson');

  let timer = setTimeout(cleanup, 12000);

  function cleanup() {
    clearTimeout(timer);
    host.remove();
    activeToastCleanup = null;
  }

  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', () => {
    timer = setTimeout(cleanup, 6000);
  });
  closeBtn.addEventListener('click', cleanup);

  copyMd.addEventListener('click', async () => {
    const ok = await copyToClipboard(markdownText);
    copyMd.textContent = ok ? 'Copied ✓' : 'Copy failed';
    setTimeout(() => { copyMd.textContent = 'Copy Markdown'; }, 1600);
  });

  copyJson.addEventListener('click', async () => {
    const ok = await copyToClipboard(jsonText);
    copyJson.textContent = ok ? 'Copied ✓' : 'Copy failed';
    setTimeout(() => { copyJson.textContent = 'Copy JSON'; }, 1600);
  });

  activeToastCleanup = cleanup;
}
