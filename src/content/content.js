import { EXTRACTION_MODES, MESSAGE_TYPES, OUTPUT_FORMATS } from '../core/constants.js';
import { normalizeDocument } from '../core/normalizer.js';
import { serializeDocument } from '../core/serializer.js';
import { buildSmartLayout } from '../core/smart-classifier.js';
import { copyToClipboard } from '../utils/clipboard.js';
import { getSettings } from '../utils/storage.js';
import { extractDocument } from './extractor.js';
import { cancelElementPicker, showResultToast, startElementPicker } from './picker.js';

function finalizeDocument(rawIr, hygiene) {
  const normalized = normalizeDocument(rawIr, hygiene);
  if (normalized.mode === EXTRACTION_MODES.SMART) {
    return buildSmartLayout(normalized);
  }
  return normalized;
}

if (!globalThis.__WEBSIFT_CONTENT_LOADED__) {
  globalThis.__WEBSIFT_CONTENT_LOADED__ = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === MESSAGE_TYPES.PING) {
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === MESSAGE_TYPES.EXTRACT_PAGE) {
      (async () => {
        try {
          const settings = message.settings || (await getSettings());
          const rawIr = extractDocument(document, {
            mode: message.mode || settings.defaultMode,
            viewportOnly: Boolean(message.viewportOnly),
            settings
          });
          const docIr = finalizeDocument(rawIr, settings.hygiene);
          sendResponse({ ok: true, docIr });
        } catch (error) {
          sendResponse({ ok: false, error: error?.message || 'Extraction failed.' });
        }
      })();
      return true;
    }

    if (message.type === MESSAGE_TYPES.START_PICKER) {
      (async () => {
        const settings = message.settings || (await getSettings());
        startElementPicker({
          onPick: async (targetElement) => {
            try {
              const rawIr = extractDocument(document, {
                targetElement,
                settings
              });
              const docIr = finalizeDocument(rawIr, settings.hygiene);
              const mdResult = serializeDocument(docIr, OUTPUT_FORMATS.MARKDOWN, settings.filters);
              const jsonResult = serializeDocument(docIr, OUTPUT_FORMATS.JSON, settings.filters);

              showResultToast({
                title: 'Element Extracted',
                stats: mdResult.stats,
                markdownText: mdResult.text,
                jsonText: jsonResult.text
              });

              await chrome.runtime.sendMessage({
                type: MESSAGE_TYPES.ELEMENT_PICKED,
                docIr
              });
            } catch {
              // Ignore if popup/background channel closed
            }
          }
        });
        sendResponse({ ok: true });
      })();
      return true;
    }

    if (message.type === MESSAGE_TYPES.CANCEL_PICKER) {
      cancelElementPicker();
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === MESSAGE_TYPES.COPY_TEXT) {
      copyToClipboard(message.text || '').then((copied) => {
        sendResponse({ ok: copied });
      });
      return true;
    }

    return false;
  });
}
