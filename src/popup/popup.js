import { wrapAsAiPrompt } from '../core/ai-prompt.js';
import { EXTRACTION_MODES, MESSAGE_TYPES, OUTPUT_FORMATS } from '../core/constants.js';
import { serializeDocument } from '../core/serializer.js';
import { computeStats } from '../core/token-estimator.js';
import { copyToClipboard } from '../utils/clipboard.js';
import { sendToTab } from '../utils/messaging.js';
import { consumePendingSelection, getSettings } from '../utils/storage.js';

const FORMAT_LABELS = {
  [OUTPUT_FORMATS.MARKDOWN]: 'Markdown',
  [OUTPUT_FORMATS.JSON]: 'JSON',
  [OUTPUT_FORMATS.PLAINTEXT]: 'Plain Text'
};

const els = {
  modeBtns: Array.from(document.querySelectorAll('.mode-btn')),
  formatTabs: Array.from(document.querySelectorAll('.format-tab')),
  filterInputs: Array.from(document.querySelectorAll('[data-filter]')),
  searchInput: document.getElementById('searchInput'),
  compactJsonChip: document.getElementById('compactJsonChip'),
  promptWrapCheck: document.getElementById('promptWrapCheck'),
  promptBar: document.getElementById('promptBar'),
  promptInstruction: document.getElementById('promptInstruction'),
  viewportBtn: document.getElementById('viewportBtn'),
  pickBtn: document.getElementById('pickBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  optionsBtn: document.getElementById('optionsBtn'),
  selectionBanner: document.getElementById('selectionBanner'),
  clearSelectionBtn: document.getElementById('clearSelectionBtn'),
  warningsBanner: document.getElementById('warningsBanner'),
  statusOverlay: document.getElementById('statusOverlay'),
  previewText: document.getElementById('previewText'),
  statTokens: document.getElementById('statTokens'),
  statWords: document.getElementById('statWords'),
  statChars: document.getElementById('statChars'),
  statBlocks: document.getElementById('statBlocks'),
  statReduction: document.getElementById('statReduction'),
  privacyNote: document.getElementById('privacyNote'),
  copyBtn: document.getElementById('copyBtn')
};

const state = {
  tab: null,
  settings: null,
  mode: EXTRACTION_MODES.SMART,
  format: OUTPUT_FORMATS.MARKDOWN,
  viewportOnly: false,
  promptWrap: false,
  promptInstruction: '',
  filters: {},
  searchQuery: '',
  docIr: null,
  currentOutput: ''
};

function setStatus(message, isError = false) {
  if (!message) {
    els.statusOverlay.classList.add('hidden');
    els.statusOverlay.classList.remove('error');
    return;
  }
  els.statusOverlay.textContent = message;
  els.statusOverlay.classList.remove('hidden');
  els.statusOverlay.classList.toggle('error', isError);
}

function syncControls() {
  for (const btn of els.modeBtns) {
    btn.classList.toggle('active', btn.dataset.mode === state.mode);
  }
  for (const tab of els.formatTabs) {
    const active = tab.dataset.format === state.format;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  for (const input of els.filterInputs) {
    const key = input.dataset.filter;
    input.checked = Boolean(state.filters[key]);
  }
  const isSelection = state.docIr?.mode === EXTRACTION_MODES.SELECTION;
  els.selectionBanner.classList.toggle('hidden', !isSelection);
  els.compactJsonChip?.classList.toggle('hidden', state.format !== OUTPUT_FORMATS.JSON);
  els.viewportBtn?.classList.toggle('active', state.viewportOnly);
  els.viewportBtn?.classList.toggle('hidden', isSelection);
  els.promptBar?.classList.toggle('hidden', !state.promptWrap);

  const label = FORMAT_LABELS[state.format] || 'Markdown';
  els.copyBtn.textContent = state.promptWrap ? `Copy AI Prompt (${label})` : `Copy ${label}`;
  els.copyBtn.disabled = !state.currentOutput;

  els.privacyNote.textContent =
    state.settings?.hygiene?.redactSecrets && state.settings?.hygiene?.redactEmails
      ? '100% Local · PII & Secrets Redacted'
      : state.settings?.hygiene?.redactSecrets
        ? '100% Local · Secrets Redacted'
        : '100% Local Processing';
}

function renderWarnings(warnings) {
  if (!warnings || warnings.length === 0) {
    els.warningsBanner.classList.add('hidden');
    els.warningsBanner.textContent = '';
    els.warningsBanner.title = '';
    return;
  }
  const msg = `Note: ${warnings.join(' ')}`;
  els.warningsBanner.textContent = msg;
  els.warningsBanner.title = msg;
  els.warningsBanner.classList.remove('hidden');
}

function syncPopupViewportHeight() {
  if (window.innerHeight >= 260 && window.innerHeight < document.documentElement.scrollHeight) {
    const h = `${window.innerHeight}px`;
    document.documentElement.style.height = h;
    document.body.style.height = h;
  }
}

function renderOutput() {
  if (!state.docIr) {
    state.currentOutput = '';
    els.previewText.value = '';
    syncControls();
    return;
  }

  const { text, stats, filteredIr } = serializeDocument(state.docIr, state.format, {
    ...state.filters,
    searchQuery: state.searchQuery
  });

  const finalOutput = state.promptWrap && text
    ? wrapAsAiPrompt(text, {
        format: state.format,
        docIr: state.docIr,
        instruction: state.promptInstruction,
        viewportOnly: state.viewportOnly
      })
    : text;

  const finalStats = state.promptWrap && finalOutput ? computeStats(finalOutput, filteredIr) : stats;

  state.currentOutput = finalOutput;
  els.previewText.value = finalOutput || '(No content matched current filters)';

  els.statTokens.textContent = `~${finalStats.estimatedTokens.toLocaleString()}`;
  const tokenStatWrap = els.statTokens.parentElement;
  tokenStatWrap?.classList.remove('stat-budget-good', 'stat-budget-warn', 'stat-budget-heavy');
  tokenStatWrap?.classList.add(
    finalStats.estimatedTokens <= 4000
      ? 'stat-budget-good'
      : finalStats.estimatedTokens <= 16000
        ? 'stat-budget-warn'
        : 'stat-budget-heavy'
  );

  els.statWords.textContent = finalStats.words.toLocaleString();
  els.statChars.textContent = finalStats.characters.toLocaleString();
  els.statBlocks.textContent = finalStats.elementCount.toLocaleString();
  els.statReduction.textContent = `${finalStats.reductionPercent}%`;

  renderWarnings(
    state.docIr.warnings || state.docIr.page?.warnings || state.docIr.metadata?.warnings || []
  );
  syncControls();
  syncPopupViewportHeight();
}

async function runPageExtraction(mode) {
  if (!state.tab?.id) return;
  state.mode = mode;
  syncControls();
  setStatus('Extracting webpage...');

  try {
    const res = await sendToTab(
      state.tab.id,
      {
        type: MESSAGE_TYPES.EXTRACT_PAGE,
        mode,
        viewportOnly: state.viewportOnly,
        settings: state.settings
      },
      state.tab.url
    );

    if (!res?.ok || !res.docIr) {
      throw new Error(res?.error || 'Could not extract content from this tab.');
    }

    state.docIr = res.docIr;
    setStatus(null);
    renderOutput();
  } catch (err) {
    state.docIr = null;
    renderOutput();
    setStatus(err?.message || 'Extraction failed on this page.', true);
  }
}

async function handleCopy() {
  if (!state.currentOutput) return;
  const ok = await copyToClipboard(state.currentOutput);
  const original = els.copyBtn.textContent;
  els.copyBtn.textContent = ok ? 'Copied ✓' : 'Copy failed';
  setTimeout(() => {
    els.copyBtn.textContent = original;
  }, 1500);
}

async function handlePickElement() {
  if (!state.tab?.id) return;
  try {
    await sendToTab(
      state.tab.id,
      {
        type: MESSAGE_TYPES.START_PICKER,
        settings: state.settings
      },
      state.tab.url
    );
    window.close();
  } catch (err) {
    setStatus(err?.message || 'Unable to start picker on this page.', true);
  }
}

function bindEvents() {
  for (const btn of els.modeBtns) {
    btn.addEventListener('click', () => {
      runPageExtraction(btn.dataset.mode);
    });
  }

  for (const tab of els.formatTabs) {
    tab.addEventListener('click', () => {
      state.format = tab.dataset.format;
      renderOutput();
    });
  }

  for (const input of els.filterInputs) {
    input.addEventListener('change', () => {
      state.filters[input.dataset.filter] = input.checked;
      renderOutput();
    });
  }

  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value;
    renderOutput();
  });

  els.promptWrapCheck?.addEventListener('change', () => {
    state.promptWrap = els.promptWrapCheck.checked;
    renderOutput();
    if (state.promptWrap) els.promptInstruction?.focus();
  });

  els.promptInstruction?.addEventListener('input', () => {
    state.promptInstruction = els.promptInstruction.value;
    renderOutput();
  });

  els.viewportBtn?.addEventListener('click', () => {
    state.viewportOnly = !state.viewportOnly;
    runPageExtraction(state.mode);
  });

  els.refreshBtn.addEventListener('click', () => {
    runPageExtraction(state.mode);
  });

  els.clearSelectionBtn.addEventListener('click', () => {
    runPageExtraction(state.settings?.defaultMode || EXTRACTION_MODES.SMART);
  });

  els.pickBtn.addEventListener('click', handlePickElement);
  els.copyBtn.addEventListener('click', handleCopy);
  els.optionsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleCopy();
    }
  });
}

async function init() {
  syncPopupViewportHeight();
  window.addEventListener('resize', syncPopupViewportHeight);
  bindEvents();
  state.settings = await getSettings();
  state.mode = state.settings.defaultMode;
  state.format = state.settings.defaultFormat;
  state.filters = { ...state.settings.filters };
  syncControls();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tab = tab || null;

  if (!state.tab?.id) {
    setStatus('No active tab detected.', true);
    return;
  }

  // Clear pending badge if user opened popup after element picker
  chrome.action.setBadgeText({ text: '', tabId: state.tab.id });

  const pending = await consumePendingSelection(state.tab.id);
  if (pending) {
    state.docIr = pending;
    setStatus(null);
    renderOutput();
    return;
  }

  await runPageExtraction(state.mode);
}

init();
