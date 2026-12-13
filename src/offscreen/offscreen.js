import { MESSAGE_TYPES } from '../core/constants.js';
import { copyToClipboard } from '../utils/clipboard.js';

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== MESSAGE_TYPES.OFFSCREEN_COPY) return false;

  copyToClipboard(message.text || '').then((ok) => {
    sendResponse({ ok });
  });
  return true;
});
