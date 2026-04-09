/**
 * PDF fetch and merge logic — runs in the service worker context.
 *
 * PDFs are fetched via chrome.scripting.executeScript so the request
 * originates from the page's origin (same-origin), avoiding CORS issues.
 * The bytes are returned as a base64 string and decoded here before
 * being processed with pdf-lib.
 */

import { PDFDocument } from 'pdf-lib'
import { parsePageRange } from './page-range.js'

export { parsePageRange }

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Self-contained function injected into the page context to fetch a PDF.
 * Must not reference any closed-over variables.
 *
 * @param {string} url
 * @returns {Promise<{ok: true, data: string}|{ok: false, error: string}>}
 */
function pageFetchPdf(url) {
  return fetch(url, { credentials: 'include' })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`)
      return r.arrayBuffer()
    })
    .then((buf) => {
      const bytes = new Uint8Array(buf)
      let binary = ''
      // Process in chunks to avoid call-stack overflow on large files
      const chunkSize = 8192
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)))
      }
      return { ok: true, data: btoa(binary) }
    })
    .catch((err) => ({ ok: false, error: err.message }))
}

/**
 * Fetches a PDF from the page's origin by injecting a fetch call into the tab.
 *
 * @param {number} tabId
 * @param {string} url
 * @returns {Promise<string>} base64-encoded PDF bytes
 */
async function fetchPdfViaTab(tabId, url) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: pageFetchPdf,
    args: [url],
  })

  if (!results?.[0]?.result) {
    throw new Error('No result from page-context fetch.')
  }

  const result = results[0].result
  if (!result.ok) throw new Error(result.error)
  return result.data
}

/**
 * Decodes a base64 string to a Uint8Array.
 * @param {string} base64
 * @returns {Uint8Array}
 */
function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Fetches, extracts pages from, and merges the selected PDF items.
 *
 * @param {object} opts
 * @param {number}   opts.tabId      - Active tab to fetch PDFs from
 * @param {import('./models.js').MatchedItem[]} opts.items - Items to process
 * @param {number[]} opts.pageRange  - 0-indexed page numbers to extract per PDF
 * @param {(progress: {current: number, total: number, filename: string}) => void} opts.onProgress
 *
 * @returns {Promise<{mergedBytes: Uint8Array, errors: import('./models.js').ProcessingError[]}>}
 */
export async function mergeSelectedPdfs({ tabId, items, pageRange, onProgress }) {
  const mergedDoc = await PDFDocument.create()
  const errors = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i]

    onProgress({ current: i + 1, total: items.length, filename: item.filename || item.url })

    try {
      const base64 = await fetchPdfViaTab(tabId, item.url)
      const bytes = base64ToBytes(base64)
      const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true })

      const pageCount = srcDoc.getPageCount()

      // Clamp requested pages to what's actually available
      const validPages = pageRange.filter(p => p >= 0 && p < pageCount)
      const pagesToCopy = validPages.length > 0 ? validPages : [0]

      const copied = await mergedDoc.copyPages(srcDoc, pagesToCopy)
      copied.forEach(page => mergedDoc.addPage(page))
    } catch (err) {
      errors.push({
        filename: item.filename || item.url,
        error: err.message ?? String(err),
      })
    }
  }

  const mergedBytes = await mergedDoc.save()
  return { mergedBytes, errors }
}
