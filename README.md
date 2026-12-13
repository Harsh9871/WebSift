# WebSift

### Extract the signal. Skip the noise.

**WebSift** is an open-source Chrome extension (Manifest V3) that extracts meaningful webpage content locally from the DOM and converts it into clean, structured, AI-ready **Markdown**, **JSON**, or **Plain Text**.

Stop taking multiple screenshots of long webpages or pasting noisy HTML just to explain what you're seeing to an AI agent.

---

## Core Capabilities

- **Two Complementary Extraction Foundations + Article/Selection**:
  - **Smart** *(default)*: 3-stage semantic engine (**Detection → Classification → Compression**) built on top of DOM mode. Recognizes toolbars, file-tabs, code editors (`CodeMirror`, `Monaco`, `Ace`, code `<textarea>`s), search interfaces, preview panes, console/status bars, modals, forms, and link groups while omitting redundant default flags.
  - **DOM**: Preserves the faithful nested HTML tag hierarchy, meaningful attributes (`aria-label`, `title`, `role`, `href`, `placeholder`, `disabled`, `readonly`, `required`, `invalid`, `active`), `tab` nodes, and `code-editor` roles while collapsing meaningless empty wrapper `div`s.
  - **Article**: Focuses on the primary readable `<main>` / `<article>` body using text-and-link density scoring.
  - **Element Picker**: Interactive Shadow-DOM-isolated inspector (`↑`/`↓` to widen/narrow DOM selection) with an instant Copy toast and session handoff back to the popup.
  - **Screen (Viewport-Only) Capture**: Extracts only what is currently visible inside the browser viewport—a direct, token-lean replacement for taking viewport screenshots.
- **One-Stop AI Agent Bridge**:
  - Switch instantly between **Markdown**, **JSON** (including **Compact JSON**), and **Plain Text** without re-querying the DOM.
  - Optional **AI Prompt** wrapper adds page metadata, viewport dimensions, and your custom question/instruction into a ready-to-paste prompt block.
  - Live **Token Budget** indicator (`~tokens`, words, chars, blocks, `%` smaller than raw HTML) and dynamic warnings for virtualized lists, lazy images, depth/size limits, or cross-origin iframes.
- **Keyboard Shortcuts & Context Menus**:
  - `Alt+Shift+E` — Open WebSift popup
  - `Alt+Shift+S` — Extract active tab and copy directly to clipboard
  - `Alt+Shift+X` — Launch interactive Element Picker
  - Right-click context menu for **Extract & Copy Page** and **Pick Element to Extract**

---

## Architecture & Pipeline

WebSift operates 100% locally in the browser with zero runtime dependencies and zero network requests:

```text
  User Action (Popup / Context Menu / Shortcut)
                      |
                      v  (on-demand activeTab + chrome.scripting)
               Content Script
                      |
                      v
         DOM Traversal & Visibility
    (Light DOM, open Shadow DOM, same-origin iframes)
                      |
                      v
            Semantic Extraction
  (Headings, Code, Tables/ARIA Grids, Forms, Lists, Media)
                      |
                      v
        Normalization & Privacy Redaction
   (URL hygiene, tracking strip, secret/token masking)
                      |
                      v
           Unified Semantic IR (AST)
                      |
            +---------+---------+
            |         |         |
            v         v         v
        Markdown    JSON    Plain Text
            |         |         |
            +---------+---------+
                      |
                      v
             Preview / Clipboard
```

### Project Structure

```text
WebSift/
├── public/icons/               # Generated PNG extension icons (16, 32, 48, 128)
├── scripts/
│   ├── build.mjs               # esbuild bundler + asset copy into dist/
│   └── generate-icons.mjs      # Pure-Node PNG icon generator
├── src/
│   ├── background/
│   │   └── service-worker.js   # On-demand injection, context menus, shortcuts, offscreen copy
│   ├── content/
│   │   ├── content.js          # Idempotent content script entry & message router
│   │   ├── dom-traverser.js    # Shadow DOM, <slot>, iframe traversal & dynamic warnings
│   │   ├── visibility.js       # Visibility checks, sr-only handling, boilerplate detection
│   │   ├── extractor.js        # Semantic IR extraction + article scoring
│   │   └── picker.js           # Shadow-DOM element picker + instant result toast
│   ├── core/
│   │   ├── constants.js        # Defaults, message types, security/tracking patterns
│   │   ├── normalizer.js       # URL hygiene, secret redaction, block deduplication
│   │   ├── filters.js          # Pure IR category & search filtering
│   │   ├── serializer.js       # Format dispatch + stats computation
│   │   └── token-estimator.js  # Token, word, char, and raw-HTML reduction estimator
│   ├── formatters/
│   │   ├── markdown.js
│   │   ├── json.js
│   │   └── plaintext.js
│   ├── offscreen/              # MV3 offscreen document for headless shortcut clipboard copy
│   ├── popup/                  # Extension popup UI
│   ├── options/                # Extension settings page
│   └── utils/                  # Clipboard, messaging, and storage helpers
├── tests/                      # Automated unit & fixture tests (node --test + jsdom)
├── manifest.json               # Chrome Extension Manifest V3
└── package.json
```

---

## Privacy and Security

Privacy is built into every layer of WebSift:

- **Least-Privilege Permissions**: Uses `activeTab` and `scripting` for on-demand injection only when invoked—no broad `<all_urls>` host permissions.
- **100% Local**: Zero backend servers, zero telemetry, zero external API calls.
- **Strict Input & PII Redaction**: Excludes `type="hidden"` and `type="password"` inputs, `autocomplete="cc-*"` / `one-time-code` fields, and sensitive field names; redacts personal email addresses, paired account badges, Bearer tokens, JWTs, API keys, and auth query parameters (`?token=`, `#access_token=`) by default (configurable in Options).
- **Ephemeral Selection Handoff**: Picked-element results are passed through memory-only `chrome.storage.session` and are never written to disk.

---

## Development & Installation

### Prerequisites

- Node.js 20+ (tested on Node 24)

### Commands

```bash
# Install dev dependencies (esbuild, jsdom)
npm install

# Run the test suite
npm test

# Build the production extension into dist/
npm run build

# Run tests and build together
npm run check

# Watch mode for active development
npm run watch
```

### Load in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` directory.

---

## What WebSift Is Not

WebSift is not:
- An AI chatbot.
- A screenshot-taking tool.
- A cloud website scraper service.
- An AI API wrapper.
- A replacement for browser developer tools.
- A tool that automatically sends user data to external services.
