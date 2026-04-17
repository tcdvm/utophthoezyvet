/**
 * API helpers for the Ophtho Consult Aggregator.
 *
 * Functions prefixed with `page` are self-contained and intended to be
 * injected into the page context via chrome.scripting.executeScript.
 * They must not reference any imported or closed-over variables.
 */

// ── Page-context functions (executeScript) ────────────────────────────────────

/**
 * Fetches the medical notes list for one note class and parses it into
 * structured data. Runs in the page context so the request is same-origin.
 *
 * @param {string} url - Fully-built URL including all query params
 * @returns {Promise<{ok: boolean, data?: object[], error?: string}>}
 */
export function pageFetchAndParseNotes(url) {
  return fetch(url, { credentials: 'include' })
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`)
      return r.text()
    })
    .then(html => {
      const doc  = new DOMParser().parseFromString(html, 'text/html')
      const rows = [...doc.querySelectorAll('tr[class*="MedicalNoteRecord"]')]

      const notes = rows.map(row => {
        row.querySelectorAll('script').forEach(s => s.remove())
        const tds = [...row.querySelectorAll('td')]
        if (tds.length < 5) return null

        const td2 = tds[2]
        const td4 = tds[4]
        td4.querySelectorAll('script').forEach(s => s.remove())

        // data-record-id is on the interactive <span> inside td[2], not td[2] itself
        const consultSpan       = td2.querySelector('[data-record-class="Consult"]')
        const internalConsultId = consultSpan ? consultSpan.getAttribute('data-record-id') : null
        if (!internalConsultId) return null

        return {
          noteId:             (row.className.match(/MedicalNoteRecord(\d+)/) || [])[1] || null,
          date:               (tds[1].textContent || '').trim() || null,
          internalConsultId,
          displayedConsultId: (td2.textContent || '').trim() || null,
          author:             (td4.querySelector('b') ? td4.querySelector('b').textContent : '').trim() || null,
          noteHtml:           (td4.querySelector('.parsedown') ? td4.querySelector('.parsedown').innerHTML : '').trim() || null,
        }
      }).filter(n => n && n.internalConsultId && n.noteHtml)

      // Debug — remove once parsing is confirmed working
      if (notes.length === 0) {
        const firstRow = rows[0]
        // Get raw script content before any removal
        const scripts = firstRow ? [...firstRow.querySelectorAll('script')].map(s => s.textContent.trim().slice(0, 300)) : []
        return {
          ok: true,
          data: [],
          debug: {
            matchedRows:   rows.length,
            firstRowClass: firstRow ? firstRow.className : 'N/A',
            firstRowTdCount: firstRow ? firstRow.querySelectorAll('td').length : 0,
            td2RecordId:   firstRow ? (firstRow.querySelectorAll('td')[2] || {getAttribute: ()=>null}).getAttribute('data-record-id') : 'N/A',
            td4HasParsedown: firstRow ? !!firstRow.querySelectorAll('td')[4]?.querySelector('.parsedown') : false,
            scriptCount:   scripts.length,
            scriptSamples: scripts.slice(0, 3),
          },
        }
      }

      return { ok: true, data: notes }
    })
    .catch(err => ({ ok: false, error: err.message }))
}

/**
 * Fetches the attachments list for one consult and returns all PDF links found.
 * Runs in the page context so the request is same-origin.
 *
 * @param {string} url - Fully-built URL including all query params
 * @returns {Promise<{ok: boolean, data?: object[], debug?: object, error?: string}>}
 */
export function pageFetchAndParseAttachments(url) {
  return fetch(url, { credentials: 'include' })
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`)
      return r.text()
    })
    .then(html => {
      const doc   = new DOMParser().parseFromString(html, 'text/html')
      const links = [...doc.querySelectorAll('a[href]')]
      const pdfs  = links
        .filter(a => a.href.toLowerCase().includes('.pdf') || a.getAttribute('href').toLowerCase().includes('.pdf'))
        .map(a => ({
          url:      a.href,
          filename: (a.textContent || '').trim() || a.getAttribute('href').split('/').pop(),
          linkText: (a.textContent || '').trim(),
        }))

      // Debug on first call — remove once structure is confirmed
      if (html.length < 500 || pdfs.length === 0) {
        return {
          ok: true,
          data: pdfs,
          debug: {
            htmlLength:   html.length,
            htmlSample:   html.slice(0, 1000),
            totalLinks:   links.length,
            linkHrefs:    links.slice(0, 10).map(a => a.getAttribute('href')),
            pdfCount:     pdfs.length,
          },
        }
      }

      return { ok: true, data: pdfs }
    })
    .catch(err => ({ ok: false, error: err.message }))
}

/**
 * Tries to find a URL linking to the animal record page from the current page's DOM.
 * Looks for <a> tags and data-record-class="Animal" elements referencing the given animalId.
 * Runs in page context.
 *
 * @param {string} animalId
 * @returns {string|null}
 */
export function pageFindAnimalRecordUrl(animalId) {
  const id = String(animalId)
  // Prefer OpenTabRecord links — these include the session tab number
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') || ''
    if (href.includes('OpenTabRecord') && href.includes('Animal') && href.includes(id)) return a.href
  }
  // Fallback: any <a> referencing this animal id with "animal" in the URL
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') || ''
    if (href.includes(id) && /animal/i.test(href)) return a.href
  }
  // data-record-class="Animal" elements
  for (const el of document.querySelectorAll('[data-record-class="Animal"]')) {
    if (el.getAttribute('data-record-id') !== id) continue
    if (el.tagName === 'A' && el.href) return el.href
    const dataUrl = el.getAttribute('data-url')
    if (dataUrl) return new URL(dataUrl, location.origin).href
  }
  return null
}

/**
 * Fetches an arbitrary same-origin URL and scans its script tags for
 * jaxnew_Attach('/General/TableContent', ...) calls. Returns decoded table configs.
 * Runs in page context.
 *
 * @param {string} url
 * @returns {Promise<{ok: boolean, tables?: Array, error?: string}>}
 */
export function pageFetchUrlAndScanTableScripts(url) {
  return fetch(url, { credentials: 'include' })
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`)
      return r.text()
    })
    .then(html => {
      const doc     = new DOMParser().parseFromString(html, 'text/html')
      const results = []
      for (const script of doc.querySelectorAll('script')) {
        const text = script.textContent || ''
        if (!text.includes('/General/TableContent')) continue
        const re = /jaxnew_Attach\(\s*['"]\/General\/TableContent['"]\s*,\s*\{\s*'args'\s*:\s*'([^']*)'\s*,\s*'target'\s*:\s*'([^']*)'/g
        let m
        while ((m = re.exec(text)) !== null) {
          const rawArgs = m[1].replace(/&amp;/g, '&')
          const target  = m[2]
          const optM    = rawArgs.match(/options=([^&]+)/)
          if (!optM) continue
          try {
            const decoded = JSON.parse(atob(decodeURIComponent(optM[1])))
            results.push({ target, tableClass: decoded.Class, rawArgs, decoded })
          } catch (e) {
            results.push({ target, rawArgs, error: e.message })
          }
        }
      }
      return { ok: true, tables: results }
    })
    .catch(err => ({ ok: false, error: err.message }))
}

/**
 * Scans all <script> tags on the page for jaxnew_Attach('/General/TableContent', ...)
 * calls and returns decoded table config info for each one found.
 * Runs in page context.
 *
 * @returns {Array<{target, tableClass, rawArgs, decoded}|{target, rawArgs, error}>}
 */
export function pageScanTableContentScripts() {
  const results = []
  for (const script of document.querySelectorAll('script')) {
    const text = script.textContent || ''
    if (!text.includes('/General/TableContent')) continue
    const re = /jaxnew_Attach\(\s*['"]\/General\/TableContent['"]\s*,\s*\{\s*'args'\s*:\s*'([^']*)'\s*,\s*'target'\s*:\s*'([^']*)'/g
    let m
    while ((m = re.exec(text)) !== null) {
      const rawArgs = m[1].replace(/&amp;/g, '&')
      const target  = m[2]
      const optM    = rawArgs.match(/options=([^&]+)/)
      if (!optM) { results.push({ target, rawArgs, error: 'no options param' }); continue }
      try {
        const decoded = JSON.parse(atob(decodeURIComponent(optM[1])))
        results.push({ target, tableClass: decoded.Class, rawArgs, decoded })
      } catch (e) {
        results.push({ target, rawArgs, error: e.message })
      }
    }
  }
  return results
}

/**
 * POSTs to /General/TableContent with the supplied form body and returns all
 * PDF links found in the response HTML.
 * Runs in page context.
 *
 * @param {string} origin  - e.g. "https://utcvm.use1.ezyvet.com"
 * @param {string} body    - URL-encoded POST body (tab=…&options=…)
 */
export function pageFetchTableContentPdfs(origin, body) {
  return fetch(`${origin}/General/TableContent`, {
    method:      'POST',
    credentials: 'include',
    headers:     { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`)
      return r.text()
    })
    .then(html => {
      const doc  = new DOMParser().parseFromString(html, 'text/html')
      const links = [...doc.querySelectorAll('a[href]')]
      const pdfs  = links
        .filter(a => (a.getAttribute('href') || '').toLowerCase().includes('.pdf'))
        .map(a => ({
          url:      a.href,
          filename: (a.textContent || '').trim() || a.getAttribute('href').split('/').pop(),
          linkText: (a.textContent || '').trim(),
        }))
      return { ok: true, data: pdfs, debug: { htmlLength: html.length, linkCount: links.length } }
    })
    .catch(err => ({ ok: false, error: err.message }))
}

// ── Service-worker-side helpers ───────────────────────────────────────────────

/**
 * Builds the medicalnote/list.php URL for a given note class.
 *
 * @param {string} origin  - e.g. "https://utcvm.use1.ezyvet.com"
 * @param {object} context - Patient context from extractPatientContext()
 * @param {string} noteClass - e.g. "ConsultAssessment" | "ConsultPlan"
 */
/**
 * Builds the get-attachments.php URL for one consult.
 *
 * @param {string} origin
 * @param {object} context
 * @param {string} internalConsultId
 */
/**
 * Constructs the /General/OpenTabRecord URL for the animal (purple) tab.
 * Does not include a tab slot number — the server will open or reuse one.
 *
 * @param {string} origin
 * @param {object} context - from extractPatientContext()
 */
export function buildAnimalTabUrl(origin, context) {
  const params = new URLSearchParams({
    s:                Math.floor(Math.random() * 1e8),
    request_time:     Date.now(),
    last_active_time: Date.now() - 1,
    win_id:           context.win_id,
    tabActivity:      JSON.stringify({ loggedIn: 1, win_id: context.win_id, noUpdateLast: true }),
    basePosition:     '',
    focusedSubTab:    '',
    hasLoaded:        '',
    isDirty:          '',
    loadState:        '',
    tabClass:         'animals',
    url:              '',
    viewTitle:        '',
    sourceViewId:     '',
    recordUid:        '',
    recordClass:      'Animal',
    recordId:         context.animal_id,
    tab:              '',
  })
  return `${origin}/General/OpenTabRecord?${params}`
}

export function buildAttachmentsUrl(origin, context, internalConsultId) {
  const params = new URLSearchParams({
    s:                Math.floor(Math.random() * 1e8),
    request_time:     Date.now(),
    last_active_time: Date.now() - 1,
    win_id:           context.win_id,
    forid:            internalConsultId,
    forclass:         'Consult',
    fortype:          'consult',
    clinicid:         context.clinicid,
    type:             'small',
    setOptions:       JSON.stringify({ ItemsPerPage: 500, PageNum: 1 }),
  })
  return `${origin}/core/main/get-attachments.php?${params}`
}

/**
 * Builds the get-attachments.php URL for animal-level attachments.
 * Returns up to ~50 results (the endpoint's natural limit).
 */
export function buildAnimalAttachmentsUrl(origin, context) {
  const params = new URLSearchParams({
    s:                Math.floor(Math.random() * 1e8),
    request_time:     Date.now(),
    last_active_time: Date.now() - 1,
    win_id:           context.win_id,
    forid:            context.animal_id,
    forclass:         'Animal',
    fortype:          'animal',
    clinicid:         context.clinicid,
    type:             'small',
    setOptions:       JSON.stringify({ ItemsPerPage: 500, PageNum: 1 }),
  })
  return `${origin}/core/main/get-attachments.php?${params}`
}

export function buildNotesUrl(origin, context, noteClass) {
  const params = new URLSearchParams({
    s:                        Math.floor(Math.random() * 1e8),
    request_time:             Date.now(),
    last_active_time:         Date.now() - 1,
    win_id:                   context.win_id,
    forid:                    context.completeConsultId,
    forclass:                 'CompleteConsult',
    fortype:                  'consult',
    clinicid:                 context.clinicid,
    tab:                      '0',
    consult_id:               '',
    animal_id:                context.animal_id,
    medicalnotedata_forclass: noteClass,
    // Override pagination — fetch all records in one request
    setOptions:               JSON.stringify({ ItemsPerPage: 500, PageNum: 1 }),
  })
  return `${origin}/modules/clinical/medicalnote/list.php?${params}`
}

/**
 * Merges assessment and plan note arrays into a map keyed by internalConsultId.
 * Sorts the result newest-first by date.
 *
 * @param {object[]} assessments
 * @param {object[]} plans
 * @returns {object[]} consults
 */
export function mergeNotesByConsult(assessments, plans) {
  const map = {}

  function ensureEntry(note) {
    if (!map[note.internalConsultId]) {
      // Strip time portion from the note creation timestamp
      // ezyVet format: "04-06-2026 2:56:22am" → "04-06-2026"
      const dateOnly = (note.date || '').split(/\s/)[0]
      map[note.internalConsultId] = {
        internalConsultId:  note.internalConsultId,
        displayedConsultId: note.displayedConsultId,
        date:               dateOnly,
        assessment:         [],
        plan:               [],
        ophthoAttachment:   null,
      }
    }
  }

  for (const n of assessments) {
    ensureEntry(n)
    map[n.internalConsultId].assessment.push({ author: n.author, date: n.date, noteHtml: n.noteHtml })
  }

  for (const n of plans) {
    ensureEntry(n)
    map[n.internalConsultId].plan.push({ author: n.author, date: n.date, noteHtml: n.noteHtml })
  }

  return Object.values(map).sort((a, b) => parseEzyVetDate(b.date) - parseEzyVetDate(a.date))
}

function parseEzyVetDate(dateStr) {
  // Format: "04-06-2026 2:56:22am"
  const m = (dateStr || '').match(/^(\d{2})-(\d{2})-(\d{4})/)
  if (!m) return new Date(0)
  return new Date(+m[3], +m[1] - 1, +m[2])
}
