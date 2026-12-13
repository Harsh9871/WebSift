/**
 * Shared constants, defaults, security patterns, and protocol contracts for WebSift.
 */

export const IR_VERSION = '1.0';

export const EXTRACTION_MODES = Object.freeze({
  SMART: 'smart',
  DOM: 'dom',
  FULL: 'dom',
  ARTICLE: 'article',
  SELECTION: 'selection'
});

export const OUTPUT_FORMATS = Object.freeze({
  MARKDOWN: 'markdown',
  JSON: 'json',
  PLAINTEXT: 'plaintext'
});

export const BLOCK_CATEGORIES = Object.freeze({
  MAIN: 'main',
  NAVIGATION: 'navigation',
  INTERACTIVE: 'interactive',
  MEDIA: 'media',
  METADATA: 'metadata'
});

export const DEFAULT_SETTINGS = Object.freeze({
  defaultMode: EXTRACTION_MODES.SMART,
  defaultFormat: OUTPUT_FORMATS.MARKDOWN,
  filters: {
    includeNavigation: true,
    includeLinks: true,
    includeImages: true,
    includeForms: true,
    includeButtons: true,
    includeMetadata: true,
    compactJson: false
  },
  hygiene: {
    stripDataUris: true,
    stripTrackingParams: true,
    stripAuthParams: true,
    redactSecrets: true,
    redactEmails: true,
    maxUrlLength: 220
  },
  extraction: {
    traverseShadowDom: true,
    traverseSameOriginIframes: true,
    warnOnDynamicContent: true,
    maxDepth: 64,
    maxNodes: 25000,
    maxTextLength: 500000
  }
});

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'websift.settings.v1',
  PENDING_EXTRACTION: 'websift.pendingSelection.v1'
});

export const MESSAGE_TYPES = Object.freeze({
  PING: 'WEBSIFT_PING',
  EXTRACT_PAGE: 'WEBSIFT_EXTRACT_PAGE',
  START_PICKER: 'WEBSIFT_START_PICKER',
  CANCEL_PICKER: 'WEBSIFT_CANCEL_PICKER',
  ELEMENT_PICKED: 'WEBSIFT_ELEMENT_PICKED',
  COPY_TEXT: 'WEBSIFT_COPY_TEXT',
  OFFSCREEN_COPY: 'WEBSIFT_OFFSCREEN_COPY'
});

export const SKIPPED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'LINK',
  'META',
  'HEAD',
  'TITLE',
  'BASE',
  'OBJECT',
  'EMBED',
  'PARAM',
  'SOURCE',
  'TRACK',
  'MAP',
  'AREA'
]);

export const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'yclid',
  'ref_src',
  'ref_url',
  'igshid',
  '_hsenc',
  '_hsmi',
  'vero_id'
]);

export const AUTH_QUERY_PARAMS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'auth',
  'apikey',
  'api_key',
  'key',
  'secret',
  'session',
  'session_id',
  'sid',
  'jwt',
  'signature',
  'sig',
  'x-amz-signature',
  'x-amz-security-token',
  'x-amz-credential'
]);

export const SENSITIVE_AUTOCOMPLETE = new Set([
  'current-password',
  'new-password',
  'one-time-code',
  'cc-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
  'cc-type'
]);

export const SENSITIVE_FIELD_REGEX =
  /\b(pass(word|phrase|code)?|pwd|secret|token|api[-_]?key|auth|bearer|cvv|cvc|csc|card[-_]?num(ber)?|credit[-_]?card|ssn|social[-_]?security|pin|otp|2fa|mfa|private[-_]?key)\b/i;

export const SECRET_PATTERNS = [
  { name: 'JWT', regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { name: 'Bearer', regex: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  { name: 'OpenAI/StripeKey', regex: /\b(?:sk|rk|pk)_(?:live|test|proj)?[A-Za-z0-9_-]{16,}\b/g },
  { name: 'GitHubToken', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: 'AWSKey', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'SlackToken', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g }
];

export const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

export const ACCOUNT_BADGE_PATTERN =
  /\b((?:[A-Z][a-z]+\s+)?Account\s*:\s*|Signed in as\s+|Logged in as\s+)([^\n()]{1,80}?)\s*\(\[REDACTED_EMAIL\]\)/g;

export const SIGNED_IN_USER_PATTERN = /\b(Signed in as|Logged in as)\s+([@A-Za-z0-9._-]{2,40})\b/gi;

export const BOILERPLATE_HINT_REGEX =
  /\b(cookie[-_]?(banner|consent|notice|popup)|gdpr|onetrust|cmp-|ad-?(slot|banner|container|unit)|advertisement|sponsored|newsletter[-_]?(modal|popup|box)|promo[-_]?banner|social[-_]?share|share[-_]?buttons|toast[-_]?container)\b/i;

export const SR_ONLY_CLASS_REGEX = /\b(sr-only|visually-hidden|screen-reader-text|a11y-hidden)\b/i;
