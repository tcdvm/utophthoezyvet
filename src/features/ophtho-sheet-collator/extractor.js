/**
 * DOM extraction logic for the Ophtho Sheet Collator.
 *
 * IMPORTANT: extractAllCandidates() is passed directly to
 * chrome.scripting.executeScript({ func }) and therefore runs in the
 * target page's context. It must be entirely self-contained — no imports,
 * no closed-over variables. Only browser globals (document, etc.) are available.
 *
 * Filtering happens in the service worker via matcher.js, not here.
 */

/**
 * Self-contained function executed in the page context.
 * Walks every <tr> on the page and collects anchor links with their context.
 *
 * @returns {import('./models.js').RawCandidate[]}
 */
export function extractAllCandidates() {
  const candidates = []
  let id = 0

  // Scope to the active workspace tab only — inactive tabs share the DOM
  // but their parent has class "rtabdetails ... active" only when visible.
  const activeTab = document.querySelector('.rtabdetails.active')
  const root = activeTab ?? document
  const rows = root.querySelectorAll('tr')

  rows.forEach((row) => {
    const rowText = (row.innerText || '').trim()
    const links = row.querySelectorAll('a[href]')

    links.forEach((link) => {
      const href = link.href // browser resolves relative URLs to absolute
      if (!href || href.startsWith('javascript:') || href === '#') return

      const linkText = (link.innerText || link.textContent || '').trim()

      // Derive a filename from the URL path
      let filename = ''
      try {
        const urlObj = new URL(href)
        const pathParts = urlObj.pathname.split('/')
        const raw = pathParts[pathParts.length - 1]
        filename = decodeURIComponent(raw) || linkText || href
      } catch {
        filename = linkText || href
      }

      candidates.push({
        id: `candidate-${id++}`,
        url: href,
        linkText,
        rowText,
        filename,
      })
    })
  })

  return candidates
}
