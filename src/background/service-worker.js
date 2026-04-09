/**
 * Background service worker — MV3
 *
 * Responsibilities:
 *  1. Open the side panel when the toolbar action is clicked.
 *  2. Accept a long-lived port connection from the side panel.
 *  3. Handle SCAN_PAGE: inject the extractor into the active tab, filter
 *     results via matcher, return matched items.
 *  4. Handle PROCESS_PDFS: fetch, merge and download the selected PDFs,
 *     streaming progress updates back to the side panel.
 */

import { MSG, PORT_NAME } from '../shared/messaging.js'
import { extractAllCandidates } from '../features/ophtho-sheet-collator/extractor.js'
import { filterCandidates } from '../features/ophtho-sheet-collator/matcher.js'
import { mergeSelectedPdfs } from '../features/ophtho-sheet-collator/pdf-processor.js'
import { parsePageRange } from '../features/ophtho-sheet-collator/page-range.js'

// ── Side panel registration ───────────────────────────────────────────────────

// Open the side panel when the user clicks the extension icon.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(() => {
    // Older Chrome versions may not support setPanelBehavior — fail silently.
  })

// ── Port-based communication with the side panel ─────────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return

  port.onMessage.addListener(async (msg) => {
    switch (msg.type) {
      case MSG.SCAN_PAGE:
        await handleScanPage(port)
        break

      case MSG.PROCESS_PDFS:
        await handleProcessPdfs(port, msg)
        break

      default:
        console.warn('[SW] Unknown message type:', msg.type)
    }
  })
})

// ── Handlers ─────────────────────────────────────────────────────────────────

async function handleScanPage(port) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })

    if (!tab?.id) {
      port.postMessage({ type: MSG.SCAN_RESULT, candidates: [], error: 'No active tab found.' })
      return
    }

    // Step 1: extract raw candidates from the page (runs in page context)
    const execResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractAllCandidates,
    })

    const rawCandidates = execResults?.[0]?.result ?? []

    // Step 2: filter using matcher rules (runs here in the service worker)
    const matched = filterCandidates(rawCandidates)

    port.postMessage({ type: MSG.SCAN_RESULT, candidates: matched })
  } catch (err) {
    port.postMessage({
      type: MSG.SCAN_RESULT,
      candidates: [],
      error: `Scan failed: ${err.message ?? err}`,
    })
  }
}

async function handleProcessPdfs(port, msg) {
  const { items, extractionConfig } = msg

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })

    if (!tab?.id) {
      port.postMessage({ type: MSG.PROCESS_ERROR, error: 'No active tab found.' })
      return
    }

    const pageRange =
      extractionConfig.mode === 'first-page'
        ? [0]
        : parsePageRange(extractionConfig.range)

    const { mergedBytes, errors } = await mergeSelectedPdfs({
      tabId: tab.id,
      items,
      pageRange,
      onProgress: (progress) => {
        port.postMessage({ type: MSG.PROCESS_PROGRESS, ...progress })
      },
    })

    // Download the merged PDF via the Chrome Downloads API
    const blob = new Blob([mergedBytes], { type: 'application/pdf' })
    const blobUrl = URL.createObjectURL(blob)

    await chrome.downloads.download({
      url: blobUrl,
      filename: 'ophtho-sheets-merged.pdf',
      saveAs: false,
    })

    // Revoke after a short delay to ensure the download starts
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000)

    port.postMessage({ type: MSG.PROCESS_DONE, errors })
  } catch (err) {
    port.postMessage({
      type: MSG.PROCESS_ERROR,
      error: `Processing failed: ${err.message ?? err}`,
    })
  }
}
