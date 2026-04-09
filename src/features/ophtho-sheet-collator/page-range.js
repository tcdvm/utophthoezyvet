/**
 * Page-range parsing utility.
 * Shared between the side panel (validation) and the service worker (processing).
 *
 * Accepted formats:
 *   "1"      → [0]        (single page, 0-indexed)
 *   "1-3"    → [0, 1, 2]  (range, 0-indexed)
 *   "1,3,5"  → [0, 2, 4]  (comma-separated, 0-indexed)
 *
 * @param {string} rangeStr
 * @returns {number[]} 0-indexed page numbers
 */
export function parsePageRange(rangeStr) {
  const trimmed = (rangeStr ?? '').trim()
  if (!trimmed) return [0]

  // Single integer: "1"
  if (/^\d+$/.test(trimmed)) {
    return [Math.max(0, parseInt(trimmed, 10) - 1)]
  }

  // Range: "N-M"
  if (/^\d+-\d+$/.test(trimmed)) {
    const [start, end] = trimmed.split('-').map(n => parseInt(n, 10) - 1)
    if (start > end) return [start]
    const pages = []
    for (let i = start; i <= end; i++) pages.push(i)
    return pages
  }

  // Comma-separated: "N,M,..."
  return trimmed
    .split(',')
    .map(n => parseInt(n.trim(), 10) - 1)
    .filter(n => !isNaN(n) && n >= 0)
}
