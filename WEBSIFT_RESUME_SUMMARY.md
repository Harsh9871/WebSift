# WebSift — Technical Project Summary for Resume

---

## 1. Project Overview

**WebSift** is a local-first Chrome Extension (Manifest V3) that extracts structured, AI-ready context (**Markdown**, **JSON**, and **Plain Text**) directly from rendered webpage DOMs.

### Problem Solved
Developers frequently share webpage context with LLM agents to debug UI issues, explain layouts, inspect forms/tables, or review documentation. The common workarounds—taking multiple viewport screenshots or copying raw HTML/innerText—have drawbacks:
- **Screenshots** consume high vision-token budgets across scrolled viewports and omit inspectable attributes (`href` destinations, `disabled`/`readonly`/`aria-invalid` states, exact copyable code).
- **Raw HTML** bloats context windows with scripts, inline styles, SVG markup, hidden nodes, and deeply nested wrapper elements.
- **Flat `innerText` extraction** flattens hierarchy, breaks tables and nested lists, drops link destinations, and concatenates unrelated UI labels.

### Why WebSift Differs from Plain Webpage Text Extraction
Instead of dumping flat text, WebSift builds a **Semantic Tree Intermediate Representation (IR)** that preserves document hierarchy, accessibility attributes, and interaction states, with configurable output modes (**DOM**, **Smart**, **Article**, **Selection**, and **Viewport-only Screen** capture) and built-in PII/secret redaction.

---

## 2. Technical Implementation

### Browser Extension Architecture (Manifest V3)
- **Least-Privilege Permissions** ([manifest.json](manifest.json)): Uses `activeTab`, `scripting`, `storage`, `contextMenus`, and `offscreen` with zero `<all_urls>` host permissions.
- **On-Demand Injection** ([src/utils/messaging.js](src/utils/messaging.js), [src/content/content.js](src/content/content.js)): Pings the active tab and injects the IIFE-bundled content script via `chrome.scripting.executeScript` only when invoked by user action (toolbar popup, right-click context menu, or `Alt+Shift+E`/`S`/`X` commands).
- **Service Worker & Offscreen Clipboard** ([src/background/service-worker.js](src/background/service-worker.js), [src/offscreen/offscreen.js](src/offscreen/offscreen.js)): Coordinates context menus, keyboard shortcuts, transient selection handoff (`chrome.storage.session`), and MV3 offscreen document fallback for headless clipboard writes.
- **Shadow-DOM Element Picker** ([src/content/picker.js](src/content/picker.js)): Injects a closed Shadow-DOM hover inspector supporting `ArrowUp`/`ArrowDown` parent-child DOM navigation, `Click`/`Enter` extraction, `Esc` cancellation, and an in-page copy toast.
- **UI & Settings** ([src/popup/popup.js](src/popup/popup.js), [src/options/options.js](src/options/options.js)): Vanilla HTML/CSS/JS popup (520×440 compact frame with dynamic viewport clamping and isolated preview scrolling) and options page persisting user configuration in `chrome.storage.local`.
- **Build & Packaging** ([scripts/build.mjs](scripts/build.mjs), [scripts/package.mjs](scripts/package.mjs)): Zero runtime dependencies; `esbuild` bundles the content script as an IIFE and extension pages as ESM into `dist/` and packages a Chrome-loadable `.zip`.

### DOM Extraction & Traversal
- **Multi-Boundary Traversal** ([src/content/dom-traverser.js](src/content/dom-traverser.js), [src/content/extractor.js](src/content/extractor.js)): Traverses Light DOM, `<slot>` distributions, open `shadowRoot` trees, and same-origin `<iframe>` documents.
- **Visibility & Viewport Filtering** ([src/content/visibility.js](src/content/visibility.js)): Excludes `display: none`, `visibility: hidden`, `hidden`, `aria-hidden="true"`, `input[type="hidden"]`, and extension overlay nodes (`data-websift-ui`), while preserving screen-reader-only (`sr-only`) accessible labels and supporting viewport-only intersection filtering (`isElementInViewport`).
- **Semantic & Editor Signals** ([src/content/smart-signals.js](src/content/smart-signals.js)): Detects ARIA roles, active/disabled/readonly/required/invalid states, `form="id"` external submit associations, standard rich code-editor DOMs (CodeMirror, Monaco, Ace, code `<textarea>`s) while stripping line-number gutters, `<table>` (`colspan` normalization) and ARIA `role="grid"`/`role="table"`, `<dl>`, `<details>`, `<form>`, and `<pre>` code blocks.

### Semantic Content Processing & Serialization
- **Normalization & Redaction** ([src/core/normalizer.js](src/core/normalizer.js)): Resolves relative link URLs via `new URL()`, strips `data:` URIs and tracking query params (`utm_*`, `fbclid`, `gclid`), masks auth query/hash params (`token`, `sig`, `access_token`), redacts Bearer/JWT/API key patterns, masks email addresses and `Signed in as` / account badges by default, and drops invalid/empty destinations (`#`, `javascript:void(0)`) without inventing URLs.
- **Two Core Output Foundations** ([src/core/smart-classifier.js](src/core/smart-classifier.js), [src/core/filters.js](src/core/filters.js), [src/core/serializer.js](src/core/serializer.js)):
  - **DOM Mode**: Faithful nested `{ page, content }` tree preserving tags, hierarchy, and meaningful attributes.
  - **Smart Mode**: 3-stage pipeline (Detection → Classification → Compression) built on DOM Mode that groups `toolbar`, `editor`/`file-tabs`, `search_interface`, `card_list`/`card`, `preview`, `console`, `settings`, `navigation`, `sidebar`, `modal`, and `link_group` blocks while omitting default falsey flags.
- **Formatters & Prompt Wrapper** ([src/formatters/markdown.js](src/formatters/markdown.js), [src/formatters/json.js](src/formatters/json.js), [src/formatters/plaintext.js](src/formatters/plaintext.js), [src/core/ai-prompt.js](src/core/ai-prompt.js)): Pure serializers rendering Markdown, pretty or minified JSON, Plain Text, and an optional AI prompt envelope.
- **Token Estimation** ([src/core/token-estimator.js](src/core/token-estimator.js)): Lightweight BPE-aware heuristic estimating character, word, block, and token counts alongside `%` reduction vs. raw HTML.

### Error Handling & Extraction Limitations
- **Budget Guardrails**: Configurable `maxDepth` (default 64), `maxNodes` (25,000), and `maxTextLength` (500,000) with explicit truncation warnings surfaced in metadata and the UI.
- **Incomplete-Capture Warnings**: Reports skipped cross-origin `<iframe>`s, virtualized grids (`aria-rowcount` > rendered rows), unloaded lazy images, `aria-busy="true"` loading regions, and collapsed `<details>` bodies.
- **Known Boundaries**: Cannot read closed Shadow DOM (`mode: 'closed'`), cross-origin `<iframe>` internals, or unmounted virtualized scroll rows; `estimateTokens` is an approximation rather than a model-specific BPE tokenizer.

---

## 3. Engineering Challenges & Solutions

1. **Preserving Webpage Hierarchy Without Wrapper Bloat**
   - *Challenge*: Modern SPAs wrap simple controls and lists in deep chains of non-semantic `<div>` containers, inflating JSON token counts without adding meaning; conversely, aggressively stripping all `<div>`s breaks DOM debugging fidelity.
   - *Solution*: Separated **DOM Mode** (collapses only consecutive empty `div -> div` chains while preserving immediate container structure and `aria-label`/`title`/`role` attributes) from **Smart Mode** (collapses single-child wrapper `div`s and groups related siblings into semantic blocks).

2. **Preventing Text Duplication & Label Concatenation Across Heterogeneous Sites**
   - *Challenge*: Storing both parent `text` and child `children` duplicated content on mixed link containers (e.g., language selectors), blind adjacent-sibling deduplication deleted legitimate repeated cards (e.g., multiple `"0 votes"` badges on Q&A feeds), and joining adjacent `<span>` badges glued unrelated labels together (`"0 votes0 answers"`).
   - *Solution*: Omitted parent `text` in JSON whenever structured `children` exist, removed blind sibling deduplication in `normalizer.js`, and added `isDiscreteLabelGroup` to keep adjacent inline badge/link elements as separate child nodes.

3. **Distinguishing Interactive App UIs from Plain Forms & Paragraphs**
   - *Challenge*: Web IDEs, search pages, and dashboards use `<form>` wrappers around code editors or search inputs, and use `<button>`/`<div>`/`<span>` strips for file tabs—causing naive extractors to misclassify code editors as user forms and filenames as paragraphs.
   - *Solution*: Built a generic, zero-domain-hardcoding classifier (`smart-signals.js` + `smart-classifier.js`) using ARIA roles (`tablist`, `tab`, `toolbar`, `search`), editor-engine DOM markers (CodeMirror, Monaco, Ace, code `<textarea>`), and sibling filename patterns to group `editor`, `file-tabs`, `search_interface`, and `card_list` nodes while preserving `disabled`, `readonly`, `required`, `invalid`, and `active` states.

4. **Handling Dynamic, Collapsed, & Inaccessible Content Honestly**
   - *Challenge*: Naive DOM traversal silently ignores cross-origin iframes, reads collapsed `<details>` bodies as if visible, or misses Shadow DOM components.
   - *Solution*: Pierces open `shadowRoot` and `<slot>` trees, skips collapsed `<details>` body nodes unless `open` is set, emits explicit `{ tag: 'iframe', inaccessible: true, reason: 'cross-origin' }` markers, and surfaces structured warnings for unloaded lazy images, `aria-busy="true"` regions, and virtualized row counts.

5. **MV3 Popup Lifecycle & Least-Privilege Constraints**
   - *Challenge*: Chrome closes extension popups immediately when clicking the host page (breaking element picking), and service workers lack DOM/clipboard access for headless shortcuts.
   - *Solution*: Used `activeTab` + on-demand `chrome.scripting` injection, implemented a closed Shadow-DOM element picker with an instant copy toast plus memory-only `chrome.storage.session` handoff back to the popup, and added an MV3 `offscreen` document fallback for headless shortcut clipboard writes.

---

## 4. Benchmark Results

### Methodology & Scope
- **Runner**: Automated headless Google Chrome (`1280 × 800` CSS pixels, `deviceScaleFactor: 1`) via Chrome DevTools Protocol in [scripts/benchmark-screenshots.mjs](scripts/benchmark-screenshots.mjs) (`npm run benchmark`), serving **seven local HTML fixtures** (not live production websites) over localhost HTTP.
- **Lazy-Load Handling**: Scrolls through each page in `800px` increments and waits for `document.images` completion (bounded timeout) before measuring `pageHeight = document.scrollingElement.scrollHeight` and resetting scroll to `y = 0`.
- **Consistent Screenshot & Vision-Token Measurement**: Computes `screenshotCount = Math.ceil(pageHeight / 800)` and captures consecutive non-overlapping PNG slices (`height = Math.min(800, pageHeight - offsetY)`), reading actual PNG IHDR dimensions for every slice. Image tokens were calculated consistently from those pixel dimensions using:
  - **OpenAI Vision (`detail: "high"` tiling configuration)**: scales image to `<= 2048×2048`, clamps shortest side to `<= 768px`, and computes `85 + 170 * (Math.ceil(w / 512) * Math.ceil(h / 512))`.
  - **Claude Vision (pixel-area configuration)**: clamps longest edge to `<= 1568px` and computes `Math.ceil((w * h) / 750)`.
- **Limitations**: Benchmarks measure **seven local HTML fixtures**, not seven live production websites; do not capture content inside nested `overflow` scroll containers or inaccessible cross-origin iframes; WebSift text tokens use the heuristic `estimateTokens` function; and **equivalent AI task accuracy is not claimed** without separate downstream task evaluation.

### Measured Results (`1280 × 800` Viewport)

| Fixture | Page Height | Screenshots (`1280×800` + partial) | Est. OpenAI Vision Tokens | Est. Claude Vision Tokens | Raw HTML Tokens | WebSift DOM JSON | WebSift Smart JSON | WebSift Compact JSON | WebSift Smart MD |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `google-home.html` | 800px | 1 (`1280×800`) | 1,105 | 1,366 | 614 | 1,499 | 514 | 316 | **184** |
| `github-repo.html` | 2114px | 3 (`2×800`, `1×514`) | 3,315 | 3,610 | 597 | 1,153 | 668 | 374 | **196** |
| `stackoverflow-questions.html` | 1772px | 3 (`2×800`, `1×172`) | 2,805 | 3,026 | 583 | 1,356 | 703 | 386 | **192** |
| `postman-workspace.html` | 1241px | 2 (`1×800`, `1×441`) | 1,700 | 2,119 | 517 | 933 | 590 | 349 | **191** |
| `websift-demo.html` | 800px | 1 (`1280×800`) | 1,105 | 1,366 | 720 | 1,536 | 706 | 380 | **197** |
| `article.html` | 800px | 1 (`1280×800`) | 1,105 | 1,366 | 382 | 564 | 347 | 236 | **118** |
| `dashboard.html` | 800px | 1 (`1280×800`) | 1,105 | 1,366 | 395 | 1,046 | 365 | 229 | **144** |

### Seven-Fixture Aggregate Results (`1280 × 800` Viewport)
- **OpenAI Vision (`detail: "high"`)**: **1,749** average tokens
- **Claude Vision (`w × h / 750`)**: **2,031** average tokens
- **WebSift DOM JSON**: **1,155** average tokens
- **WebSift Smart JSON**: **556** average tokens
- **WebSift Compact JSON**: **324** average tokens
- **WebSift Smart Markdown**: **175** average tokens

**Calculated Token Reductions (Across All 7 HTML Fixtures):**
- **Smart Markdown**: **90.0%** reduction vs. OpenAI Vision (`175` vs. `1,749`) and **91.4%** reduction vs. Claude Vision (`175` vs. `2,031`).
- **Compact JSON**: **81.5%** reduction vs. OpenAI Vision (`324` vs. `1,749`) and **84.0%** reduction vs. Claude Vision (`324` vs. `2,031`).

### Automated Test Coverage
- **29/29 tests passing** via `node --test tests/**/*.test.js` (`jsdom` DOM fixtures covering extraction, visibility, normalization/redaction, Smart classification, formatters, viewport filtering, and Google/GitHub/Stack Overflow/Postman regression cases).

---

## 5. Resume Output

### A. One-Line Project Description
**WebSift** — Local-first Chrome Extension (Manifest V3) that parses rendered webpage DOMs into structured, PII-redacted Markdown, JSON, and Plain Text context for LLM workflows.

### B. Four Concise Resume Bullet Points
- Developed a local-first Chrome extension for semantic webpage extraction and AI-ready serialization, reducing measured input-token consumption by approximately 90% compared with screenshot-based webpage input across seven HTML fixtures.
- Architected a zero-runtime-dependency Manifest V3 extension using `activeTab`, on-demand `chrome.scripting` injection, a service worker, an offscreen clipboard document, and a closed Shadow-DOM element picker with `chrome.storage.session` handoff.
- Built a multi-stage DOM extraction and semantic classification engine traversing Light DOM, open Shadow DOM, and same-origin iframes to preserve HTML/ARIA hierarchy, detect code editors, search interfaces, tables, forms, and repeated cards, and surface truncation/inaccessibility warnings.
- Implemented client-side privacy and URL hygiene normalization—redacting passwords, hidden inputs, sensitive fields, API keys/JWTs, emails, and logged-in account identifiers—validated by 29 `jsdom` tests and a headless Chrome CDP benchmark (`81.5%–84.0%` token reduction with Compact JSON; `90.0%–91.4%` with Smart Markdown across 7 local HTML fixtures).

### C. Technical Stack
- **Languages & Runtime**: JavaScript (ES Modules), HTML5, CSS3, Node.js (v24)
- **Browser APIs**: Chrome Extension Manifest V3 (`activeTab`, `scripting`, `storage.local`, `storage.session`, `contextMenus`, `offscreen`, `commands`), Native DOM APIs, Shadow DOM, Clipboard API
- **Tooling & Testing**: `esbuild`, `node:test`, `jsdom`, Chrome DevTools Protocol (headless Google Chrome)

---

## 6. Claims to Verify Before Putting on Your Resume
1. **Fixture vs. Production Scope**: Be explicit that the `~90%` reduction (`90.0%` vs. OpenAI Vision; `91.4%` vs. Claude Vision) was measured across **seven local HTML fixtures**, not seven live production websites.
2. **Task Accuracy Caveat**: Do not claim equivalent downstream AI task accuracy (e.g., visual CSS/layout debugging accuracy vs. screenshots) unless separately tested.
3. **Tokenization Basis**: Vision token counts (`1,749` OpenAI `detail: "high"`; `2,031` Claude `w×h/750`) are computed from actual captured PNG pixel dimensions using documented provider tiling formulas, and text tokens use `estimateTokens` rather than live API billing logs.
4. **Test Coverage & Compatibility**: `29/29` unit/regression tests pass in `jsdom` (`npm test`) and headless Chrome 158 was verified via CDP (`npm run benchmark`); manually verify the unpacked `dist/` extension in desktop Chrome before citing live-site usage.
5. **Release / Distribution**: Do not claim Chrome Web Store publication, active users, or downloads unless you publish and measure them.
