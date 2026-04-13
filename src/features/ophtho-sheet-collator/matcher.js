/**
 * Matching rules for the Ophtho Sheet Collator.
 *
 * ─── HOW TO EDIT THE MATCHING RULES ────────────────────────────────────────
 *
 *  • To change what phrases trigger a match, edit REQUIRED_PHRASES below.
 *  • To add an exclusion keyword, add it to EXCLUDED_PHRASES.
 *  • To require a date, set REQUIRE_DATE to true (it is true by default).
 *  • To add more date formats, add a regex to DATE_PATTERNS.
 *  • The top-level entry point is filterCandidates().
 *
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Runs in the service worker context — imports and module scope are fine here.
 */

// ── Configuration ────────────────────────────────────────────────────────────

/**
 * At least one of these phrases (case-insensitive) must appear in the combined
 * link text + row text + filename for the item to be considered a match.
 *
 * @type {string[]}
 */
const REQUIRED_PHRASES = ['ophtho sheet']

/**
 * If any of these phrases appear in the combined text, the item is excluded
 * even if a required phrase matched. Leave empty to disable exclusions.
 *
 * @type {string[]}
 */
const EXCLUDED_PHRASES = []

/**
 * When true, items must also contain a recognisable date-like substring.
 */
const REQUIRE_DATE = true

/**
 * Date patterns tried in order. The first match wins.
 * @type {RegExp[]}
 */
const DATE_PATTERNS = [
  // MM/DD/YYYY or M/D/YY
  /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/,
  // MM-DD-YYYY
  /\b\d{1,2}-\d{1,2}-\d{2,4}\b/,
  // MM.DD.YY or MM.DD.YYYY  (e.g. "04.09.26", or "Sheet1.28.26" with no space before date)
  /(?<!\d)\d{1,2}\.\d{1,2}\.\d{2,4}(?!\.\d)/,
  // YYYY-MM-DD (ISO)
  /\b\d{4}-\d{2}-\d{2}\b/,
  // Month DD, YYYY  or  DD Month YYYY
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s+\d{1,2},?\s+\d{4}\b/i,
  /\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s+\d{4}\b/i,
]

// ── Pure helper functions ─────────────────────────────────────────────────────

/**
 * Returns a lower-cased, collapsed-whitespace version of the input.
 * @param {string} text
 * @returns {string}
 */
export function normalizeText(text) {
  return (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * Searches the text for any of the configured date patterns.
 * @param {string} text  Raw (un-normalised) text to search
 * @returns {string|null} The matched date substring, or null
 */
export function detectDate(text) {
  for (const pattern of DATE_PATTERNS) {
    const match = text.match(pattern)
    if (match) return match[0]
  }
  return null
}

/**
 * Decides whether a single raw candidate matches the Ophtho Sheet rules.
 *
 * @param {import('./models.js').RawCandidate} candidate
 * @returns {{ matched: boolean, matchReasons?: string[], detectedDate?: string|null }}
 */
export function matchCandidate(candidate) {
  const combined = `${candidate.linkText} ${candidate.rowText} ${candidate.filename}`
  const normalised = normalizeText(combined)

  // Check required phrases
  const matchedPhrase = REQUIRED_PHRASES.find(p => normalised.includes(p.toLowerCase()))
  if (!matchedPhrase) return { matched: false }

  // Check exclusions
  const excludedPhrase = EXCLUDED_PHRASES.find(p => normalised.includes(p.toLowerCase()))
  if (excludedPhrase) return { matched: false }

  const matchReasons = [`Contains "${matchedPhrase}"`]

  // Date check
  const detectedDate = detectDate(combined)
  if (REQUIRE_DATE && !detectedDate) return { matched: false }

  if (detectedDate) {
    matchReasons.push(`Date: ${detectedDate}`)
  }

  return { matched: true, matchReasons, detectedDate: detectedDate ?? null }
}

/**
 * Derives a human-friendly display label for a matched item.
 * Prefers linkText; falls back to filename.
 *
 * @param {import('./models.js').RawCandidate} candidate
 * @returns {string}
 */
function buildDisplayLabel(candidate) {
  if (candidate.linkText) return candidate.linkText
  if (candidate.filename) return candidate.filename
  return candidate.url
}

/**
 * Filters an array of raw candidates through the matching rules and returns
 * the matched items enriched with UI-ready fields.
 *
 * @param {import('./models.js').RawCandidate[]} candidates
 * @returns {import('./models.js').MatchedItem[]}
 */
export function filterCandidates(candidates) {
  const results = []

  for (const candidate of candidates) {
    const result = matchCandidate(candidate)
    if (!result.matched) continue

    results.push({
      ...candidate,
      displayLabel:  buildDisplayLabel(candidate),
      detectedDate:  result.detectedDate,
      matchReasons:  result.matchReasons,
    })
  }

  return results
}
