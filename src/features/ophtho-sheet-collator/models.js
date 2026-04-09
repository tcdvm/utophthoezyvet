/**
 * Data models / type documentation for the Ophtho Sheet Collator feature.
 *
 * These are plain JS objects (no class overhead). JSDoc types are provided
 * for editor autocompletion and documentation.
 */

/**
 * @typedef {Object} RawCandidate
 * Raw link data extracted from the page — no filtering applied yet.
 *
 * @property {string} id         - Unique ID generated during extraction
 * @property {string} url        - Absolute URL of the link (browser-resolved)
 * @property {string} linkText   - Visible text of the anchor element
 * @property {string} rowText    - Full text content of the enclosing table row
 * @property {string} filename   - Derived filename from URL or link text
 */

/**
 * @typedef {Object} MatchedItem
 * A candidate that passed the Ophtho Sheet matching rules.
 * Extends RawCandidate with match metadata.
 *
 * @property {string}      id            - Unique ID
 * @property {string}      url           - Absolute URL
 * @property {string}      linkText      - Link text
 * @property {string}      rowText       - Row text
 * @property {string}      filename      - Derived filename
 * @property {string}      displayLabel  - Human-friendly label for the UI
 * @property {string|null} detectedDate  - Date string found in the text, or null
 * @property {string[]}    matchReasons  - Short explanations of why this item matched
 */

/**
 * @typedef {Object} ExtractionConfig
 * Controls which pages are pulled from each PDF.
 *
 * @property {'first-page'|'custom'} mode  - Extraction strategy
 * @property {string}               range  - Raw range string when mode is 'custom', e.g. "1" or "1-2"
 */

/**
 * @typedef {Object} ProcessingError
 * Records a per-file failure during PDF merging.
 *
 * @property {string} filename - Filename or URL of the failed file
 * @property {string} error    - Error message
 */
