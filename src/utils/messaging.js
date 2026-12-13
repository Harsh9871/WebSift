import { MESSAGE_TYPES } from '../core/constants.js';

const RESTRICTED_PROTOCOLS = ['chrome:', 'chrome-extension:', 'edge:', 'about:', 'view-source:'];

/**
 * Check whether Chrome permits content script injection on a tab URL.
 * @param {string} [url]
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function isInjectableUrl(url) {
  if (!url) {
    return { allowed: false, reason: 'No active webpage URL found.' };
  }
  const lower = url.toLowerCase();
  if (RESTRICTED_PROTOCOLS.some((p) => lower.startsWith(p))) {
    return {
      allowed: false,
      reason: 'Chrome blocks extensions from reading internal browser pages.'
    };
  }
  if (lower.startsWith('https://chromewebstore.google.com') || lower.startsWith('https://chrome.google.com/webstore')) {
    return {
      allowed: false,
      reason: 'Chrome restricts extensions on the Chrome Web Store.'
    };
  }
  return { allowed: true };
}

/**
 * Ensure the WebSift content script is injected into the target tab on demand.
 * Uses activeTab + scripting for least-privilege execution.
 * @param {number} tabId
 * @param {string} [url]
 * @returns {Promise<void>}
 */
export async function ensureContentScript(tabId, url) {
  if (url) {
    const check = isInjectableUrl(url);
    if (!check.allowed) {
      throw new Error(check.reason);
    }
  }

  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: MESSAGE_TYPES.PING });
    if (ping?.ok) return;
  } catch {
    // Not injected yet — proceed to inject
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/content.js']
  });
}

/**
 * Send a structured message to a tab's content script.
 * @param {number} tabId
 * @param {object} message
 * @param {string} [url]
 * @returns {Promise<any>}
 */
export async function sendToTab(tabId, message, url) {
  await ensureContentScript(tabId, url);
  return chrome.tabs.sendMessage(tabId, message);
}

/**
 * Send a structured message to the background service worker.
 * @param {object} message
 * @returns {Promise<any>}
 */
export function sendToRuntime(message) {
  return chrome.runtime.sendMessage(message);
}
