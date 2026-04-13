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
    setOptions:       JSON.stringify({ ItemsPerPage: 50, PageNum: 1 }),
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
    setOptions:       JSON.stringify({ ItemsPerPage: 50, PageNum: 1 }),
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
