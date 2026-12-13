import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../core/constants.js';

const PENDING_TTL_MS = 10 * 60 * 1000;

function mergeSettings(saved = {}) {
  const rawMode = saved.defaultMode || DEFAULT_SETTINGS.defaultMode;
  return {
    defaultMode: rawMode === 'full' ? 'dom' : rawMode,
    defaultFormat: saved.defaultFormat || DEFAULT_SETTINGS.defaultFormat,
    filters: {
      ...DEFAULT_SETTINGS.filters,
      ...(saved.filters || {})
    },
    hygiene: {
      ...DEFAULT_SETTINGS.hygiene,
      ...(saved.hygiene || {})
    },
    extraction: {
      ...DEFAULT_SETTINGS.extraction,
      ...(saved.extraction || {})
    }
  };
}

/**
 * Load user settings from chrome.storage.local (falls back to defaults).
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function getSettings() {
  if (!globalThis.chrome?.storage?.local) {
    return mergeSettings();
  }
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(result?.[STORAGE_KEYS.SETTINGS]);
}

/**
 * Persist user settings to chrome.storage.local.
 * @param {object} nextSettings
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function saveSettings(nextSettings) {
  const merged = mergeSettings(nextSettings);
  if (globalThis.chrome?.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: merged });
  }
  return merged;
}

/**
 * Reset all user settings to defaults.
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function resetSettings() {
  const defaults = mergeSettings();
  if (globalThis.chrome?.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: defaults });
  }
  return defaults;
}

/**
 * Store a transiently picked element extraction in memory-only session storage
 * so sensitive page content is never persisted to disk.
 * @param {number} tabId
 * @param {object} docIr
 */
export async function savePendingSelection(tabId, docIr) {
  if (!globalThis.chrome?.storage?.session) return;
  await chrome.storage.session.set({
    [STORAGE_KEYS.PENDING_EXTRACTION]: {
      tabId,
      docIr,
      createdAt: Date.now()
    }
  });
}

/**
 * Retrieve and clear any fresh pending element extraction for the given tab.
 * @param {number} tabId
 * @returns {Promise<object | null>}
 */
export async function consumePendingSelection(tabId) {
  if (!globalThis.chrome?.storage?.session) return null;
  const result = await chrome.storage.session.get(STORAGE_KEYS.PENDING_EXTRACTION);
  const entry = result?.[STORAGE_KEYS.PENDING_EXTRACTION];
  if (!entry) return null;

  const isExpired = Date.now() - entry.createdAt > PENDING_TTL_MS;
  if (isExpired || (tabId != null && entry.tabId !== tabId)) {
    if (isExpired) {
      await chrome.storage.session.remove(STORAGE_KEYS.PENDING_EXTRACTION);
    }
    return null;
  }

  await chrome.storage.session.remove(STORAGE_KEYS.PENDING_EXTRACTION);
  return entry.docIr || null;
}
