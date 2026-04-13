/**
 * PDF fetch, annotation, and merge logic — runs in the service worker context.
 *
 * PDFs are fetched via chrome.scripting.executeScript so the request
 * originates from the page's origin (same-origin), avoiding CORS issues.
 * The bytes are returned as a base64 string and decoded here before
 * being processed with pdf-lib.
 */

import { PDFDocument, StandardFonts, rgb, PDFName, PDFDict, PDFArray, PDFNull, PDFHexString, PDFNumber } from 'pdf-lib'

// ── Date utilities ────────────────────────────────────────────────────────────

const MONTH_ABBR = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4,  jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
}

/**
 * Parses the detected date string (from matcher.js) into a Date object.
 * Handles all formats produced by DATE_PATTERNS in matcher.js.
 *
 * @param {string|null} dateStr
 * @returns {Date|null}
 */
export function parseDetectedDate(dateStr) {
  if (!dateStr) return null
  const s = dateStr.trim()
  let m

  // YYYY-MM-DD (ISO)
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return new Date(+m[1], +m[2] - 1, +m[3])

  // MM/DD/YYYY or M/D/YY
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[1] - 1, +m[2]) }

  // MM-DD-YYYY
  m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/)
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[1] - 1, +m[2]) }

  // MM.DD.YY or MM.DD.YYYY  (e.g. "04.09.26", or embedded "Sheet1.28.26" — allow leading non-digit)
  m = s.match(/(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?!\.\d)/)
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[1] - 1, +m[2]) }

  // Month DD, YYYY  (e.g. "March 15, 2025")
  m = s.match(/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i)
  if (m) {
    const mo = MONTH_ABBR[m[1].slice(0, 3).toLowerCase()]
    if (mo != null) return new Date(+m[3], mo, +m[2])
  }

  // DD Month YYYY  (e.g. "15 March 2025")
  m = s.match(/^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i)
  if (m) {
    const mo = MONTH_ABBR[m[2].slice(0, 3).toLowerCase()]
    if (mo != null) return new Date(+m[3], mo, +m[1])
  }

  return null
}

/**
 * Formats a detected date string as "M/D/YY (relative age)".
 * e.g. "3/15/25 (2 weeks ago)"
 *
 * @param {string|null} dateStr
 * @param {Date} [now]
 * @returns {string|null}
 */
export function formatAnnotation(dateStr, now = new Date()) {
  const date = parseDetectedDate(dateStr)
  if (!date || isNaN(date.getTime())) return dateStr || null

  const shortDate = `${date.getMonth() + 1}/${date.getDate()}/${String(date.getFullYear()).slice(-2)}`
  const diffDays  = Math.round((now.getTime() - date.getTime()) / 86_400_000)

  let rel
  if      (diffDays <  0)  rel = 'future date'
  else if (diffDays === 0) rel = 'today'
  else if (diffDays === 1) rel = 'yesterday'
  else if (diffDays <  7)  rel = `${diffDays} days ago`
  else if (diffDays < 14)  rel = '1 week ago'
  else if (diffDays < 21)  rel = '2 weeks ago'
  else if (diffDays < 28)  rel = '3 weeks ago'
  else if (diffDays < 45)  rel = '~1 month ago'
  else if (diffDays < 345) rel = `${Math.round(diffDays / 30)} months ago`
  else if (diffDays < 548) rel = '~1 year ago'
  else                     rel = `~${Math.round(diffDays / 365)} years ago`

  return `${shortDate} (${rel})`
}

// ── Page annotation ───────────────────────────────────────────────────────────

/**
 * Draws a bold date stamp in the upper-left corner of a page.
 *
 * @param {import('pdf-lib').PDFPage} page
 * @param {string} text   - Pre-formatted annotation string
 * @param {import('pdf-lib').PDFFont} boldFont
 */
function annotatePageWithDate(page, text, boldFont) {
  const { height } = page.getSize()
  const fontSize  = 16
  const textWidth = boldFont.widthOfTextAtSize(text, fontSize)
  const padX = 7, padY = 5
  const boxW = textWidth + padX * 2
  const boxH = fontSize + padY * 2
  const boxX = 10
  const boxY = height - boxH - 10   // near the top edge

  page.drawRectangle({
    x:      boxX,
    y:      boxY,
    width:  boxW,
    height: boxH,
    color:  rgb(0.96, 0.96, 0.96),
    opacity: 0.88,
  })

  page.drawText(text, {
    x:    boxX + padX,
    y:    boxY + padY,
    size: fontSize,
    font: boldFont,
    color:   rgb(0.85, 0.07, 0.07),
    opacity: 0.95,
  })
}

// ── PDF outline (bookmarks) ───────────────────────────────────────────────────

/**
 * Adds a PDF outline (bookmarks panel) to the merged document.
 *
 * Each successful item gets one bookmark entry. The entry title includes the
 * document label and the date annotation so the viewer can identify each sheet
 * without opening it. Clicking the bookmark jumps to the top of that page.
 *
 * The document is also set to open with the bookmarks panel visible
 * (PageMode = UseOutlines).
 *
 * @param {import('pdf-lib').PDFDocument} mergedDoc
 * @param {{ item: object, pageRef: import('pdf-lib').PDFRef }[]} successfulItems
 * @param {Date} now
 */
function addPdfOutline(mergedDoc, successfulItems, now) {
  if (successfulItems.length === 0) return

  const context = mergedDoc.context

  // Open the bookmarks panel automatically when the PDF is opened
  mergedDoc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))

  // Allocate the ref for the root Outlines dictionary up front so child items
  // can reference their Parent before the dict is fully constructed.
  const outlinesRef = context.nextRef()

  const itemRefs = successfulItems.map(({ item, pageRef }) => {
    const annotation = item.detectedDate ? formatAnnotation(item.detectedDate, now) : null
    // Just the date + relative age; fall back to label only if no date was detected
    const title = annotation ?? item.displayLabel

    // Destination: [pageRef /XYZ null null null]
    // /XYZ with null arguments means "go to the top of the page, preserve zoom"
    const dest = PDFArray.withContext(context)
    dest.push(pageRef)
    dest.push(PDFName.of('XYZ'))
    dest.push(PDFNull)
    dest.push(PDFNull)
    dest.push(PDFNull)

    const itemDict = PDFDict.withContext(context)
    // PDFHexString.fromText handles Unicode correctly (UTF-16BE with BOM)
    itemDict.set(PDFName.of('Title'),  PDFHexString.fromText(title))
    itemDict.set(PDFName.of('Parent'), outlinesRef)
    itemDict.set(PDFName.of('Dest'),   dest)

    const itemRef = context.nextRef()
    context.assign(itemRef, itemDict)
    return itemRef
  })

  // Wire up Prev / Next links so viewers render the flat list correctly
  for (let i = 0; i < itemRefs.length; i++) {
    const dict = context.lookup(itemRefs[i])
    if (i > 0)                      dict.set(PDFName.of('Prev'), itemRefs[i - 1])
    if (i < itemRefs.length - 1)    dict.set(PDFName.of('Next'), itemRefs[i + 1])
  }

  // Root Outlines dictionary
  const outlinesDict = PDFDict.withContext(context)
  outlinesDict.set(PDFName.of('Type'),  PDFName.of('Outlines'))
  outlinesDict.set(PDFName.of('First'), itemRefs[0])
  outlinesDict.set(PDFName.of('Last'),  itemRefs[itemRefs.length - 1])
  outlinesDict.set(PDFName.of('Count'), PDFNumber.of(itemRefs.length))
  context.assign(outlinesRef, outlinesDict)

  mergedDoc.catalog.set(PDFName.of('Outlines'), outlinesRef)
}

// ── PDF fetch helpers ─────────────────────────────────────────────────────────

/**
 * Self-contained function injected into the page context to fetch a PDF.
 * Must not reference any closed-over variables.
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
      const chunkSize = 8192
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)))
      }
      return { ok: true, data: btoa(binary) }
    })
    .catch((err) => ({ ok: false, error: err.message }))
}

async function fetchPdfViaTab(tabId, url) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: pageFetchPdf,
    args: [url],
  })

  if (!results?.[0]?.result) throw new Error('No result from page-context fetch.')
  const result = results[0].result
  if (!result.ok) throw new Error(result.error)
  return result.data
}

function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * @typedef {Object} MergeOptions
 * @property {boolean} [annotate=true] - Stamp each page with its detected date and relative age
 */

/**
 * Fetches the first page of each selected PDF, optionally annotates it, merges
 * them all into one document, and optionally prepends a TOC page.
 *
 * @param {object} opts
 * @param {number}   opts.tabId
 * @param {import('./models.js').MatchedItem[]} opts.items
 * @param {MergeOptions} opts.options
 * @param {(progress: {current: number, total: number, filename: string}) => void} opts.onProgress
 *
 * @returns {Promise<{mergedBytes: Uint8Array, errors: import('./models.js').ProcessingError[]}>}
 */
export async function mergeSelectedPdfs({ tabId, items, options = {}, onProgress }) {
  const { annotate = true } = options
  const now = new Date()

  const mergedDoc = await PDFDocument.create()
  const errors    = []

  // Embed fonts once — reused across all pages
  const helveticaBold = await mergedDoc.embedFont(StandardFonts.HelveticaBold)

  // Track each successfully added item and its PDFRef for outline generation
  const successfulItems = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    onProgress({ current: i + 1, total: items.length, filename: item.filename || item.url })

    try {
      const base64 = await fetchPdfViaTab(tabId, item.url)
      const bytes  = base64ToBytes(base64)
      const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true })

      if (srcDoc.getPageCount() === 0) throw new Error('PDF has no pages.')

      const [copied] = await mergedDoc.copyPages(srcDoc, [0])
      mergedDoc.addPage(copied)

      if (annotate && item.detectedDate) {
        const label = formatAnnotation(item.detectedDate, now)
        if (label) annotatePageWithDate(copied, label, helveticaBold)
      }

      // copied.ref is the PDFRef assigned during copyPages — used for bookmarks
      successfulItems.push({ item, pageRef: copied.ref })
    } catch (err) {
      errors.push({ filename: item.filename || item.url, error: err.message ?? String(err) })
    }
  }

  // Always add the PDF outline so viewers show the bookmarks panel
  addPdfOutline(mergedDoc, successfulItems, now)

  const mergedBytes = await mergedDoc.save()
  return { mergedBytes, errors }
}
