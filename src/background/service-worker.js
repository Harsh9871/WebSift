import { MESSAGE_TYPES } from '../core/constants.js';
import { serializeDocument } from '../core/serializer.js';
import { sendToTab } from '../utils/messaging.js';
import { getSettings, savePendingSelection } from '../utils/storage.js';

const MENU_EXTRACT_PAGE = 'websift-extract-page';
const MENU_PICK_ELEMENT = 'websift-pick-element';
const OFFSCREEN_PATH = 'offscreen/offscreen.html';

let badgeTimer = null;

function flashBadge(text, color, tabId) {
  clearTimeout(badgeTimer);
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  chrome.action.setBadgeText({ text, tabId });
  badgeTimer = setTimeout(() => {
    chrome.action.setBadgeText({ text: '', tabId });
  }, 2200);
}

async function copyViaOffscreen(text) {
  if (!chrome.offscreen) return false;
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)]
  });

  if (existing.length === 0) {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['CLIPBOARD'],
      justification: 'Copy extracted webpage context to clipboard when triggered via shortcut.'
    });
  }

  const res = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.OFFSCREEN_COPY,
    text
  });
  return Boolean(res?.ok);
}

async function quickExtractAndCopy(tab) {
  if (!tab?.id) return;
  try {
    const settings = await getSettings();
    const res = await sendToTab(
      tab.id,
      {
        type: MESSAGE_TYPES.EXTRACT_PAGE,
        mode: settings.defaultMode,
        settings
      },
      tab.url
    );

    if (!res?.ok || !res.docIr) {
      flashBadge('!', '#dc2626', tab.id);
      return;
    }

    const { text } = serializeDocument(res.docIr, settings.defaultFormat, settings.filters);
    const copiedInTab = await sendToTab(
      tab.id,
      { type: MESSAGE_TYPES.COPY_TEXT, text },
      tab.url
    );

    const ok = copiedInTab?.ok ? true : await copyViaOffscreen(text);
    flashBadge(ok ? '✓' : '!', ok ? '#0d9488' : '#dc2626', tab.id);
  } catch {
    flashBadge('!', '#dc2626', tab.id);
  }
}

async function triggerElementPicker(tab) {
  if (!tab?.id) return;
  try {
    const settings = await getSettings();
    await sendToTab(
      tab.id,
      { type: MESSAGE_TYPES.START_PICKER, settings },
      tab.url
    );
  } catch {
    flashBadge('!', '#dc2626', tab.id);
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_EXTRACT_PAGE,
      title: 'WebSift: Extract & Copy Page',
      contexts: ['page', 'selection']
    });
    chrome.contextMenus.create({
      id: MENU_PICK_ELEMENT,
      title: 'WebSift: Pick Element to Extract',
      contexts: ['all']
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const targetTab = tab || (await getActiveTab());
  if (!targetTab) return;

  if (info.menuItemId === MENU_EXTRACT_PAGE) {
    await quickExtractAndCopy(targetTab);
  } else if (info.menuItemId === MENU_PICK_ELEMENT) {
    await triggerElementPicker(targetTab);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (!tab) return;

  if (command === 'quick-copy-markdown') {
    await quickExtractAndCopy(tab);
  } else if (command === 'pick-element') {
    await triggerElementPicker(tab);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === MESSAGE_TYPES.ELEMENT_PICKED && message.docIr) {
    const tabId = sender?.tab?.id;
    savePendingSelection(tabId, message.docIr).then(() => {
      if (tabId != null) {
        chrome.action.setBadgeBackgroundColor({ color: '#0d9488', tabId });
        chrome.action.setBadgeText({ text: '1', tabId });
      }
      sendResponse({ ok: true });
    });
    return true;
  }
  return false;
});
