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

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Converts a Uint8Array to a base64 data URL suitable for chrome.downloads.
 * Processes in chunks to avoid call-stack limits on large files.
 */
function bytesToDataUrl(bytes) {
  let binary = ''
  const chunkSize = 8192
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)))
  }
  return `data:application/pdf;base64,${btoa(binary)}`
}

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
  const { items, options } = msg

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })

    if (!tab?.id) {
      port.postMessage({ type: MSG.PROCESS_ERROR, error: 'No active tab found.' })
      return
    }

    const { mergedBytes, errors } = await mergeSelectedPdfs({
      tabId: tab.id,
      items,
      options,
      onProgress: (progress) => {
        port.postMessage({ type: MSG.PROCESS_PROGRESS, ...progress })
      },
    })

    // Service workers don't have URL.createObjectURL, so encode as a data URL.
    const dataUrl = bytesToDataUrl(mergedBytes)

    await chrome.downloads.download({
      url: dataUrl,
      filename: 'ophtho-sheets-merged.pdf',
      saveAs: false,
    })

    port.postMessage({ type: MSG.PROCESS_DONE, errors })
  } catch (err) {
    port.postMessage({
      type: MSG.PROCESS_ERROR,
      error: `Processing failed: ${err.message ?? err}`,
    })
  }
}
