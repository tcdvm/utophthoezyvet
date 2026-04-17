/**
 * PDF generation for the Ophtho Consult Aggregator.
 *
 * Each selected consult produces one or more pages:
 *   Left half  — the ophtho sheet (embedded as a PDF form XObject)
 *   Right half — assessment and/or plan notes, rendered as laid-out text
 *
 * If the notes overflow the page height, additional pages are appended with a
 * blank left side and the notes continuing on the right.
 */

import {
  PDFDocument, StandardFonts, rgb,
  PDFName, PDFDict, PDFArray, PDFNull, PDFHexString, PDFNumber,
} from 'pdf-lib'
import { formatAnnotation } from '../ophtho-sheet-collator/pdf-processor.js'

// ── Layout constants ──────────────────────────────────────────────────────────

const NOTES_COL_W  = 400   // Fixed width of the notes column (pts)
const PAD_X        = 14    // Left/right padding inside notes column
const PAD_TOP      = 16    // Top padding
const PAD_BOT      = 16    // Bottom padding (min Y before new page)

const FS_H1        = 11    // h1 font size
const FS_H2        = 10    // h2 font size
const FS_BODY      = 9     // body / bullet font size
const FS_LABEL     = 8.5   // section label font size

const LH_H1        = 17    // h1 line height
const LH_H2        = 15    // h2 line height
const LH_BODY      = 13    // body line height
const LH_LABEL     = 16    // section label box height

const GAP_BEFORE_H1    = 8
const GAP_BEFORE_H2    = 6
const GAP_AFTER_PARA   = 3   // bullets
const GAP_AFTER_PARA_P = 7   // <p> blocks — extra breathing room between paragraphs
const GAP_BEFORE_LABEL = 8

const C_DARK    = rgb(0.08, 0.08, 0.08)
const C_MED     = rgb(0.25, 0.25, 0.25)
const C_LABEL   = rgb(0.15, 0.15, 0.45)
const C_LABEL_BG = rgb(0.91, 0.91, 0.96)

// ── Page-context PDF fetch (self-contained for executeScript) ─────────────────

function pageFetchPdf(url) {
  return fetch(url, { credentials: 'include' })
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`)
      return r.arrayBuffer()
    })
    .then(buf => {
      const bytes = new Uint8Array(buf)
      let binary = ''
      const chunkSize = 8192
      for (let i = 0; i < bytes.length; i += chunkSize)
        binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)))
      return { ok: true, data: btoa(binary) }
    })
    .catch(err => ({ ok: false, error: err.message }))
}

function base64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function fetchPdfViaTab(tabId, url) {
  const results = await chrome.scripting.executeScript({
    target: { tabId }, func: pageFetchPdf, args: [url],
  })
  if (!results?.[0]?.result) throw new Error('No result from page-context fetch.')
  const r = results[0].result
  if (!r.ok) throw new Error(r.error)
  return base64ToBytes(r.data)
}

// ── HTML → block parsing ──────────────────────────────────────────────────────

function decodeEntities(s) {
  return (s || '')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
}

function parseInlineSpans(html) {
  const spans = []
  let rem = html || ''
  while (rem.length > 0) {
    let m
    if ((m = rem.match(/^<strong[^>]*>([\s\S]*?)<\/strong>/i))) {
      const t = decodeEntities(m[1].replace(/<[^>]+>/g, ''))
      if (t) spans.push({ text: t, bold: true })
      rem = rem.slice(m[0].length)
    } else if ((m = rem.match(/^<em[^>]*>([\s\S]*?)<\/em>/i))) {
      const t = decodeEntities(m[1].replace(/<[^>]+>/g, ''))
      if (t) spans.push({ text: t, bold: false })
      rem = rem.slice(m[0].length)
    } else if ((m = rem.match(/^<br\s*\/?>/i))) {
      spans.push({ text: '\n', bold: false })
      rem = rem.slice(m[0].length)
    } else if ((m = rem.match(/^<[^>]+>/))) {
      rem = rem.slice(m[0].length)
    } else if ((m = rem.match(/^[^<]+/))) {
      const t = decodeEntities(m[0])
      if (t) spans.push({ text: t, bold: false })
      rem = rem.slice(m[0].length)
    } else {
      rem = rem.slice(1)
    }
  }
  return spans
}

/**
 * Converts parsedown HTML into a flat array of block objects.
 * Block types: 'h1' | 'h2' | 'paragraph' | 'bullet' | '__section'
 */
function htmlToBlocks(html) {
  if (!html) return []
  const blocks = []
  let rem = html.trim()
  while (rem.length > 0) {
    let m
    if ((m = rem.match(/^<h1[^>]*>([\s\S]*?)<\/h1>/i))) {
      const t = decodeEntities(m[1].replace(/<[^>]+>/g, '')).trim()
      if (t) blocks.push({ type: 'h1', text: t })
      rem = rem.slice(m[0].length).trimStart()
    } else if ((m = rem.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/i))) {
      const t = decodeEntities(m[1].replace(/<[^>]+>/g, '')).trim()
      if (t) blocks.push({ type: 'h2', text: t })
      rem = rem.slice(m[0].length).trimStart()
    } else if ((m = rem.match(/^<ul[^>]*>([\s\S]*?)<\/ul>/i))) {
      for (const li of m[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi))
        blocks.push({ type: 'bullet', spans: parseInlineSpans(li[1]) })
      rem = rem.slice(m[0].length).trimStart()
    } else if ((m = rem.match(/^<ol[^>]*>([\s\S]*?)<\/ol>/i))) {
      let idx = 1
      for (const li of m[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi))
        blocks.push({ type: 'bullet', spans: [{ text: `${idx++}. `, bold: false }, ...parseInlineSpans(li[1])] })
      rem = rem.slice(m[0].length).trimStart()
    } else if ((m = rem.match(/^<p[^>]*>([\s\S]*?)<\/p>/i))) {
      const spans = parseInlineSpans(m[1])
      if (spans.some(s => s.text.trim())) blocks.push({ type: 'paragraph', spans })
      rem = rem.slice(m[0].length).trimStart()
    } else if ((m = rem.match(/^<[^>]+>/))) {
      rem = rem.slice(m[0].length).trimStart()
    } else if ((m = rem.match(/^[^<]+/))) {
      const t = decodeEntities(m[0]).trim()
      if (t) blocks.push({ type: 'paragraph', spans: [{ text: t, bold: false }] })
      rem = rem.slice(m[0].length).trimStart()
    } else {
      rem = rem.slice(1)
    }
  }
  return blocks
}

// ── Word-wrap ─────────────────────────────────────────────────────────────────

/**
 * Splits an array of spans into visual lines that fit within maxWidth.
 * Returns an array of lines, each line being an array of {text, bold} tokens.
 */
function spansToLines(spans, maxWidth, regularFont, boldFont, fontSize) {
  // Tokenise: alternate whitespace / non-whitespace runs, preserving \n breaks
  const tokens = []
  for (const span of spans) {
    for (const part of span.text.split(/(\n)/)) {
      if (part === '\n') { tokens.push({ br: true }); continue }
      for (const tok of (part.match(/\S+|\s+/g) || []))
        tokens.push({ text: tok, bold: span.bold })
    }
  }

  const lines = []
  let line = [], lineW = 0

  for (const tok of tokens) {
    if (tok.br) { lines.push(line); line = []; lineW = 0; continue }
    const font = tok.bold ? boldFont : regularFont
    const w    = font.widthOfTextAtSize(tok.text, fontSize)
    // Skip leading whitespace on a fresh line
    if (!tok.text.trim() && lineW === 0) continue
    if (tok.text.trim() && lineW + w > maxWidth && line.length > 0) {
      lines.push(line); line = []; lineW = 0
    }
    line.push(tok); lineW += w
  }
  if (line.length > 0) lines.push(line)
  return lines
}

// ── Notes column renderer ─────────────────────────────────────────────────────

/**
 * Renders all blocks into the notes column, starting on firstPage.
 * Creates additional pages (same total width) if content overflows.
 *
 * @returns {PDFPage[]} all pages created/used (first page is firstPage)
 */
function renderNotesColumn({ mergedDoc, blocks, startX, pageW, pageH, firstPage, regularFont, boldFont }) {
  const textW = NOTES_COL_W - PAD_X * 2
  const pages = [firstPage]
  let page = firstPage
  let y    = pageH - PAD_TOP  // pdf-lib: y=0 is bottom of page

  function ensureY(needed) {
    if (y - needed < PAD_BOT) {
      page = mergedDoc.addPage([pageW, pageH])
      pages.push(page)
      y = pageH - PAD_TOP
    }
  }

  function drawLine(lineTokens, xStart, yPos, fontSize) {
    let cx = xStart
    for (const tok of lineTokens) {
      const font = tok.bold ? boldFont : regularFont
      page.drawText(tok.text, { x: cx, y: yPos, font, size: fontSize, color: C_DARK })
      cx += font.widthOfTextAtSize(tok.text, fontSize)
    }
  }

  for (const block of blocks) {
    if (block.type === '__section') {
      ensureY(GAP_BEFORE_LABEL + LH_LABEL + 4)
      y -= GAP_BEFORE_LABEL
      // Light background strip
      page.drawRectangle({
        x: startX, y: y - LH_LABEL + 4, width: NOTES_COL_W, height: LH_LABEL,
        color: C_LABEL_BG,
      })
      page.drawText(block.label, {
        x: startX + PAD_X, y: y - LH_LABEL + 4 + 4,
        font: boldFont, size: FS_LABEL, color: C_LABEL,
      })
      y -= LH_LABEL + 10   // extra space below section label
      continue
    }

    if (block.type === 'h1') {
      ensureY(GAP_BEFORE_H1 + LH_H1)
      y -= GAP_BEFORE_H1
      page.drawText(block.text || '', { x: startX + PAD_X, y, font: boldFont, size: FS_H1, color: C_DARK })
      y -= LH_H1
      continue
    }

    if (block.type === 'h2') {
      ensureY(GAP_BEFORE_H2 + LH_H2)
      y -= GAP_BEFORE_H2
      page.drawText(block.text || '', { x: startX + PAD_X, y, font: boldFont, size: FS_H2, color: C_MED })
      y -= LH_H2
      continue
    }

    if (block.type === 'paragraph' || block.type === 'bullet') {
      const prefix     = block.type === 'bullet' ? '\u2022 ' : ''
      const prefixW    = prefix ? regularFont.widthOfTextAtSize(prefix, FS_BODY) : 0
      const wrapWidth  = textW - prefixW
      const lines      = spansToLines(block.spans || [], wrapWidth, regularFont, boldFont, FS_BODY)

      for (let li = 0; li < lines.length; li++) {
        ensureY(LH_BODY)
        if (li === 0 && prefix) {
          page.drawText(prefix, { x: startX + PAD_X, y, font: regularFont, size: FS_BODY, color: C_DARK })
        }
        drawLine(lines[li], startX + PAD_X + prefixW, y, FS_BODY)
        y -= LH_BODY
      }
      y -= block.type === 'paragraph' ? GAP_AFTER_PARA_P : GAP_AFTER_PARA
      continue
    }

    if (block.type === '__attribution') {
      y += 5   // pull back up against the paragraph gap so the byline sits tight
      ensureY(LH_BODY)
      page.drawText(block.text, {
        x: startX + PAD_X, y,
        font: boldFont, size: FS_BODY - 0.5, color: C_MED,
      })
      y -= LH_BODY + GAP_AFTER_PARA
    }
  }

  return pages
}

// ── PDF outline (bookmarks) ───────────────────────────────────────────────────

function addOutline(mergedDoc, entries) {
  if (entries.length === 0) return
  const ctx = mergedDoc.context
  mergedDoc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
  const outlinesRef = ctx.nextRef()

  const itemRefs = entries.map(({ title, pageRef }) => {
    const dest = PDFArray.withContext(ctx)
    dest.push(pageRef); dest.push(PDFName.of('XYZ'))
    dest.push(PDFNull); dest.push(PDFNull); dest.push(PDFNull)
    const dict = PDFDict.withContext(ctx)
    dict.set(PDFName.of('Title'),  PDFHexString.fromText(title))
    dict.set(PDFName.of('Parent'), outlinesRef)
    dict.set(PDFName.of('Dest'),   dest)
    const ref = ctx.nextRef()
    ctx.assign(ref, dict)
    return ref
  })

  for (let i = 0; i < itemRefs.length; i++) {
    const d = ctx.lookup(itemRefs[i])
    if (i > 0)                   d.set(PDFName.of('Prev'), itemRefs[i - 1])
    if (i < itemRefs.length - 1) d.set(PDFName.of('Next'), itemRefs[i + 1])
  }

  const od = PDFDict.withContext(ctx)
  od.set(PDFName.of('Type'),  PDFName.of('Outlines'))
  od.set(PDFName.of('First'), itemRefs[0])
  od.set(PDFName.of('Last'),  itemRefs[itemRefs.length - 1])
  od.set(PDFName.of('Count'), PDFNumber.of(itemRefs.length))
  ctx.assign(outlinesRef, od)
  mergedDoc.catalog.set(PDFName.of('Outlines'), outlinesRef)
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Generates the combined consult PDF.
 *
 * @param {object} opts
 * @param {number}   opts.tabId
 * @param {object[]} opts.consults   - Selected consults with ophthoAttachment, assessment, plan
 * @param {object}   opts.options    - { includeAssessment, includePlan }
 * @param {function} opts.onProgress - ({ current, total }) callback
 * @returns {Promise<{ mergedBytes: Uint8Array, errors: object[] }>}
 */
export async function generateConsultsPdf({ tabId, consults, options = {}, onProgress }) {
  const { includeAssessment = true, includePlan = true } = options
  const now = new Date()

  const mergedDoc   = await PDFDocument.create()
  const regularFont = await mergedDoc.embedFont(StandardFonts.Helvetica)
  const boldFont    = await mergedDoc.embedFont(StandardFonts.HelveticaBold)

  const outlineEntries = []
  const errors         = []

  for (let i = 0; i < consults.length; i++) {
    const consult = consults[i]
    onProgress?.({ current: i + 1, total: consults.length })

    try {
      // Fetch and embed the ophtho sheet
      // Load with ignoreEncryption first, then embed the PDFDocument object
      // (embedPdf(bytes) doesn't support ignoreEncryption but embedPdf(doc) does)
      const pdfBytes = await fetchPdfViaTab(tabId, consult.ophthoAttachment.url)
      const srcDoc   = await PDFDocument.load(pdfBytes, { ignoreEncryption: true })
      if (srcDoc.getPageCount() === 0) throw new Error('Ophtho sheet PDF has no pages.')
      const [embeddedOphtho] = await mergedDoc.embedPdf(srcDoc, [0])
      const { width: ophthoW, height: ophthoH } = embeddedOphtho

      const sheetsOnly = !includeAssessment && !includePlan
      const pageW = sheetsOnly ? ophthoW : ophthoW + NOTES_COL_W
      const pageH = ophthoH

      // First combined page
      const firstPage = mergedDoc.addPage([pageW, pageH])
      firstPage.drawPage(embeddedOphtho, { x: 0, y: 0, width: ophthoW, height: ophthoH })

      // Date annotation — upper-left of ophtho sheet (same style as the collator)
      const dateLabel = formatAnnotation(consult.date, now)
      if (dateLabel) {
        const annFontSize = 16
        const annText     = dateLabel
        const annW        = boldFont.widthOfTextAtSize(annText, annFontSize)
        const padX = 7, padY = 5
        const boxW = annW + padX * 2
        const boxH = annFontSize + padY * 2
        const boxX = 10
        const boxY = ophthoH - boxH - 10
        firstPage.drawRectangle({ x: boxX, y: boxY, width: boxW, height: boxH,
          color: rgb(0.96, 0.96, 0.96), opacity: 0.88 })
        firstPage.drawText(annText, { x: boxX + padX, y: boxY + padY,
          size: annFontSize, font: boldFont,
          color: rgb(0.85, 0.07, 0.07), opacity: 0.95 })
      }

      if (!sheetsOnly) {
        // Build block list for notes column
        const blocks = []

        const isOrphan   = consult.internalConsultId === null
        const noNoteText = isOrphan
          ? 'Not found — non-ophtho-primary-service consult?'
          : 'Not recorded.'

        if (includeAssessment) {
          blocks.push({ type: '__section', label: 'ASSESSMENT' })
          const assessmentNotes = consult.assessment ?? []
          if (assessmentNotes.length > 0) {
            for (const note of assessmentNotes) {
              if (note.noteHtml) blocks.push(...htmlToBlocks(note.noteHtml))
              const parts = [note.author, note.date].filter(Boolean)
              if (parts.length) blocks.push({ type: '__attribution', text: `— ${parts.join(', ')}` })
            }
          } else {
            blocks.push({ type: 'paragraph', spans: [{ text: noNoteText, bold: false }] })
          }
        }

        if (includePlan) {
          blocks.push({ type: '__section', label: 'PLAN' })
          const planNotes = consult.plan ?? []
          if (planNotes.length > 0) {
            for (const note of planNotes) {
              if (note.noteHtml) blocks.push(...htmlToBlocks(note.noteHtml))
              const parts = [note.author, note.date].filter(Boolean)
              if (parts.length) blocks.push({ type: '__attribution', text: `— ${parts.join(', ')}` })
            }
          } else {
            blocks.push({ type: 'paragraph', spans: [{ text: noNoteText, bold: false }] })
          }
        }

        // Render notes column (may create additional overflow pages)
        renderNotesColumn({
          mergedDoc, blocks,
          startX: ophthoW, pageW, pageH,
          firstPage, regularFont, boldFont,
        })
      }

      // Bookmark points to the first page of this consult
      outlineEntries.push({ title: dateLabel || consult.date || '—', pageRef: firstPage.ref })

    } catch (err) {
      errors.push({
        filename: consult.ophthoAttachment?.filename || consult.date || '?',
        error:    err.message ?? String(err),
      })
    }
  }

  addOutline(mergedDoc, outlineEntries)
  const mergedBytes = await mergedDoc.save()
  return { mergedBytes, errors }
}
