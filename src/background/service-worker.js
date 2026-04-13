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
import { filterCandidates, detectDate } from '../features/ophtho-sheet-collator/matcher.js'
import { mergeSelectedPdfs } from '../features/ophtho-sheet-collator/pdf-processor.js'
import { extractPatientContext } from '../features/consult-aggregator/extractor.js'
import { pageFetchAndParseNotes, buildNotesUrl, mergeNotesByConsult,
         pageFetchAndParseAttachments, buildAttachmentsUrl, buildAnimalAttachmentsUrl } from '../features/consult-aggregator/api.js'
import { generateConsultsPdf } from '../features/consult-aggregator/pdf-generator.js'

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

      case MSG.FETCH_CONSULTS:
        await handleFetchConsults(port)
        break

      case MSG.GENERATE_CONSULTS:
        await handleGenerateConsults(port, msg)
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

// ── Fetch consults handler ────────────────────────────────────────────────────

async function handleFetchConsults(port) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) {
      port.postMessage({ type: MSG.FETCH_ERROR, error: 'No active tab found.' })
      return
    }

    // Step 1: extract patient context from the page
    port.postMessage({ type: MSG.FETCH_PROGRESS, message: 'Detecting patient…' })

    const ctxResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func:   extractPatientContext,
    })
    const context = ctxResults?.[0]?.result
    if (!context) {
      port.postMessage({
        type:  MSG.FETCH_ERROR,
        error: 'No patient context found. Navigate to a patient page with a Complete History button.',
      })
      return
    }

    const origin = new URL(tab.url).origin
    console.log('[Aggregator] context:', JSON.stringify(context))

    // Step 2: fetch assessments and plans in parallel from the page context
    port.postMessage({ type: MSG.FETCH_PROGRESS, message: 'Fetching assessments & plans…' })

    const assessUrl = buildNotesUrl(origin, context, 'ConsultAssessment')
    const planUrl   = buildNotesUrl(origin, context, 'ConsultPlan')
    console.log('[Aggregator] assessUrl:', assessUrl)

    const [assessmentResult, planResult] = await Promise.all([
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func:   pageFetchAndParseNotes,
        args:   [assessUrl],
      }),
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func:   pageFetchAndParseNotes,
        args:   [planUrl],
      }),
    ])

    const assessRes = assessmentResult?.[0]?.result
    const planRes   = planResult?.[0]?.result

    console.log('[Aggregator] assessRes ok:', assessRes?.ok, '| data len:', assessRes?.data?.length)
    if (assessRes?.debug) console.log('[Aggregator] assessRes debug:', JSON.stringify(assessRes.debug))
    console.log('[Aggregator] planRes ok:',   planRes?.ok,   '| data len:', planRes?.data?.length)
    if (planRes?.debug)   console.log('[Aggregator] planRes debug:',   JSON.stringify(planRes.debug))

    if (!assessRes?.ok) throw new Error(`Assessments fetch failed: ${assessRes?.error ?? 'unknown'}`)
    if (!planRes?.ok)   throw new Error(`Plans fetch failed: ${planRes?.error ?? 'unknown'}`)

    // Step 3: merge notes into consults grouped by internalConsultId
    const consults = mergeNotesByConsult(assessRes.data, planRes.data)
    console.log('[Aggregator] merged consults:', consults.length)

    // Step 4: fetch attachments for each consult, find ophtho sheets
    port.postMessage({ type: MSG.FETCH_PROGRESS, message: `Fetching attachments for ${consults.length} consults…` })

    // Fetch all consults' attachments in parallel
    const attachmentResults = await Promise.all(
      consults.map(c =>
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func:   pageFetchAndParseAttachments,
          args:   [buildAttachmentsUrl(origin, context, c.internalConsultId)],
        }).then(r => ({ consultId: c.internalConsultId, result: r?.[0]?.result }))
      )
    )

    // Log the first result for diagnostics
    const firstAtt = attachmentResults[0]
    if (firstAtt?.result?.debug) {
      console.log('[Aggregator] attachment debug (first consult):', JSON.stringify(firstAtt.result.debug))
    } else {
      console.log('[Aggregator] first attachment result:', JSON.stringify(firstAtt?.result)?.slice(0, 300))
    }

    // Attach ophtho sheet to each consult (filter: filename has "ophtho" + "sheet")
    for (const { consultId, result } of attachmentResults) {
      if (!result?.ok) continue
      const consult = consults.find(c => c.internalConsultId === consultId)
      if (!consult) continue
      const ophtho = (result.data ?? []).find(att => {
        const t = ((att.filename || '') + ' ' + (att.linkText || '')).toLowerCase()
        return t.includes('ophtho') && t.includes('sheet')
      })
      consult.ophthoAttachment = ophtho ?? null
      // Use the date from the ophtho sheet filename — more reliable than the note creation time
      if (ophtho) {
        const filenameDate = detectDate(ophtho.filename || ophtho.linkText || '')
        if (filenameDate) consult.date = filenameDate
      }
    }

    // Only surface consults that have an ophtho sheet
    const ophthoConsults = consults.filter(c => c.ophthoAttachment !== null)
    console.log('[Aggregator] consults with ophtho sheets:', ophthoConsults.length)

    // Step 5: fetch animal-level attachments to find orphaned ophtho sheets.
    // Limited to the first ~50 results the GET endpoint returns.
    // If the patient has more attachments and some ophtho sheets are missed,
    // the user can use the Ophtho Sheet Collator to gather them separately.
    port.postMessage({ type: MSG.FETCH_PROGRESS, message: 'Checking for orphaned ophtho sheets…' })

    const allAnimalAtts = []
    const animalAttUrl = buildAnimalAttachmentsUrl(origin, context)
    const animalAttRaw = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func:   pageFetchAndParseAttachments,
      args:   [animalAttUrl],
    })
    const animalAttRes = animalAttRaw?.[0]?.result
    console.log('[Aggregator] animal atts: ok=%s count=%d', animalAttRes?.ok, animalAttRes?.data?.length)
    if (animalAttRes?.ok) allAnimalAtts.push(...(animalAttRes.data ?? []))
    console.log('[Aggregator] animal att filenames:', JSON.stringify(allAnimalAtts.map(a => a.filename)))

    if (allAnimalAtts.length > 0) {
      // Collect URLs already claimed by a consult-level ophtho sheet
      const claimedUrls = new Set(ophthoConsults.map(c => c.ophthoAttachment?.url).filter(Boolean))

      const orphans = allAnimalAtts.filter(att => {
        const t = ((att.filename || '') + ' ' + (att.linkText || '')).toLowerCase()
        return t.includes('ophtho') && t.includes('sheet') && !claimedUrls.has(att.url)
      })
      console.log('[Aggregator] orphaned ophtho sheets:', orphans.length)

      for (const att of orphans) {
        const filenameDate = detectDate(att.filename || att.linkText || '')
        ophthoConsults.push({
          internalConsultId:  null,
          displayedConsultId: null,
          date:               filenameDate || '',
          assessment:         null,
          plan:               null,
          ophthoAttachment:   att,
        })
      }

      // Re-sort combined list newest-first
      ophthoConsults.sort((a, b) => {
        const parse = s => {
          if (!s) return new Date(0)
          // MM-DD-YYYY
          let m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/)
          if (m) return new Date(+m[3], +m[1] - 1, +m[2])
          // MM.DD.YY or MM.DD.YYYY
          m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/)
          if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[1] - 1, +m[2]) }
          // MM/DD/YYYY
          m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
          if (m) return new Date(+m[3], +m[1] - 1, +m[2])
          return new Date(0)
        }
        return parse(b.date) - parse(a.date)
      })
    }

    port.postMessage({
      type:     MSG.FETCH_DONE,
      patient:  context,
      consults: ophthoConsults,
    })
  } catch (err) {
    port.postMessage({
      type:  MSG.FETCH_ERROR,
      error: `Fetch failed: ${err.message ?? err}`,
    })
  }
}

async function handleGenerateConsults(port, msg) {
  const { consults, options, patient } = msg
  console.log('[Generate] received, consults:', consults?.length, 'patient:', JSON.stringify(patient), 'options:', JSON.stringify(options))
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) {
      port.postMessage({ type: MSG.GENERATE_ERROR, error: 'No active tab found.' })
      return
    }
    console.log('[Generate] tab found:', tab.id)

    const { mergedBytes, errors } = await generateConsultsPdf({
      tabId: tab.id,
      consults,
      options,
      onProgress: ({ current, total }) => {
        console.log('[Generate] progress:', current, '/', total)
        port.postMessage({ type: MSG.GENERATE_PROGRESS, current, total })
      },
    })

    console.log('[Generate] mergedBytes length:', mergedBytes?.length, 'errors:', errors?.length)
    const today      = new Date()
    const dateStamp  = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const patientStr = (patient?.patientName || 'Unknown Patient').replace(/[^a-zA-Z0-9 _-]/g, '').trim()
    const filename   = `${patientStr} Ophtho Consults ${dateStamp}.pdf`

    const dataUrl = bytesToDataUrl(mergedBytes)
    await chrome.downloads.download({
      url:      dataUrl,
      filename,
      saveAs:   false,
    })

    port.postMessage({ type: MSG.GENERATE_DONE, errors })
  } catch (err) {
    port.postMessage({ type: MSG.GENERATE_ERROR, error: `Generation failed: ${err.message ?? err}` })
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

    // Try to get patient name for the filename
    let patientStr = 'Unknown Patient'
    try {
      const ctxResults = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func:   extractPatientContext,
      })
      const name = ctxResults?.[0]?.result?.patientName
      if (name) patientStr = name.replace(/[^a-zA-Z0-9 _-]/g, '').trim()
    } catch (_) { /* non-fatal — fall back to generic name */ }

    const today     = new Date()
    const dateStamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const filename  = `${patientStr} Ophtho Sheets ${dateStamp}.pdf`

    // Service workers don't have URL.createObjectURL, so encode as a data URL.
    const dataUrl = bytesToDataUrl(mergedBytes)

    await chrome.downloads.download({
      url: dataUrl,
      filename,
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
