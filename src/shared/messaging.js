/**
 * Message type constants shared between the side panel and the service worker.
 * Both ends must use these same values.
 */
export const MSG = {
  // Side panel → service worker
  SCAN_PAGE:    'SCAN_PAGE',
  PROCESS_PDFS: 'PROCESS_PDFS',

  // Service worker → side panel
  SCAN_RESULT:      'SCAN_RESULT',
  PROCESS_PROGRESS: 'PROCESS_PROGRESS',
  PROCESS_DONE:     'PROCESS_DONE',
  PROCESS_ERROR:    'PROCESS_ERROR',
}

/**
 * Port name used when the side panel connects to the service worker.
 */
export const PORT_NAME = 'sidepanel'
