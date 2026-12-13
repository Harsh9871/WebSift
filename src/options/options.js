import { DEFAULT_SETTINGS } from '../core/constants.js';
import { getSettings, resetSettings, saveSettings } from '../utils/storage.js';

const form = document.getElementById('settingsForm');
const resetBtn = document.getElementById('resetBtn');
const saveStatus = document.getElementById('saveStatus');

const FILTER_KEYS = Object.keys(DEFAULT_SETTINGS.filters);
const HYGIENE_BOOL_KEYS = [
  'redactSecrets',
  'redactEmails',
  'stripAuthParams',
  'stripTrackingParams',
  'stripDataUris'
];
const EXTRACTION_BOOL_KEYS = ['traverseShadowDom', 'traverseSameOriginIframes', 'warnOnDynamicContent'];

let statusTimer = null;

function showStatus(msg) {
  clearTimeout(statusTimer);
  saveStatus.textContent = msg;
  statusTimer = setTimeout(() => {
    saveStatus.textContent = '';
  }, 2000);
}

function populateForm(settings) {
  document.getElementById('defaultMode').value = settings.defaultMode;
  document.getElementById('defaultFormat').value = settings.defaultFormat;
  document.getElementById('maxUrlLength').value = settings.hygiene.maxUrlLength;

  for (const key of FILTER_KEYS) {
    document.getElementById(key).checked = Boolean(settings.filters[key]);
  }
  for (const key of HYGIENE_BOOL_KEYS) {
    document.getElementById(key).checked = Boolean(settings.hygiene[key]);
  }
  for (const key of EXTRACTION_BOOL_KEYS) {
    document.getElementById(key).checked = Boolean(settings.extraction[key]);
  }
  document.getElementById('maxDepth').value = settings.extraction.maxDepth;
  document.getElementById('maxNodes').value = settings.extraction.maxNodes;
  document.getElementById('maxTextLength').value = settings.extraction.maxTextLength;
}

function readForm(current) {
  const filters = {};
  for (const key of FILTER_KEYS) {
    filters[key] = document.getElementById(key).checked;
  }
  const hygiene = { ...current.hygiene };
  for (const key of HYGIENE_BOOL_KEYS) {
    hygiene[key] = document.getElementById(key).checked;
  }
  const parsedMaxLen = Number.parseInt(document.getElementById('maxUrlLength').value, 10);
  hygiene.maxUrlLength = Number.isFinite(parsedMaxLen) && parsedMaxLen >= 0 ? parsedMaxLen : 220;

  const extraction = { ...current.extraction };
  for (const key of EXTRACTION_BOOL_KEYS) {
    extraction[key] = document.getElementById(key).checked;
  }
  const parsedDepth = Number.parseInt(document.getElementById('maxDepth').value, 10);
  extraction.maxDepth = Number.isFinite(parsedDepth) && parsedDepth >= 5 ? parsedDepth : 32;
  const parsedNodes = Number.parseInt(document.getElementById('maxNodes').value, 10);
  extraction.maxNodes = Number.isFinite(parsedNodes) && parsedNodes >= 100 ? parsedNodes : 25000;
  const parsedText = Number.parseInt(document.getElementById('maxTextLength').value, 10);
  extraction.maxTextLength = Number.isFinite(parsedText) && parsedText >= 1000 ? parsedText : 500000;

  return {
    defaultMode: document.getElementById('defaultMode').value,
    defaultFormat: document.getElementById('defaultFormat').value,
    filters,
    hygiene,
    extraction
  };
}

let currentSettings = await getSettings();
populateForm(currentSettings);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  currentSettings = await saveSettings(readForm(currentSettings));
  showStatus('Settings saved ✓');
});

resetBtn.addEventListener('click', async () => {
  currentSettings = await resetSettings();
  populateForm(currentSettings);
  showStatus('Defaults restored');
});
