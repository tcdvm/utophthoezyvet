/**
 * Message type constants shared between the side panel and the service worker.
 * Both ends must use these same values.
 */
export const MSG = {
  // Side panel → service worker
  SCAN_PAGE:       'SCAN_PAGE',
  PROCESS_PDFS:    'PROCESS_PDFS',
  FETCH_CONSULTS:    'FETCH_CONSULTS',
  GENERATE_CONSULTS: 'GENERATE_CONSULTS',

  // Service worker → side panel
  SCAN_RESULT:      'SCAN_RESULT',
  PROCESS_PROGRESS: 'PROCESS_PROGRESS',
  PROCESS_DONE:     'PROCESS_DONE',
  PROCESS_ERROR:    'PROCESS_ERROR',
  FETCH_PROGRESS:    'FETCH_PROGRESS',
  FETCH_DONE:        'FETCH_DONE',
  FETCH_ERROR:       'FETCH_ERROR',
  GENERATE_PROGRESS: 'GENERATE_PROGRESS',
  GENERATE_DONE:     'GENERATE_DONE',
  GENERATE_ERROR:    'GENERATE_ERROR',
}

/**
 * Port name used when the side panel connects to the service worker.
 */
export const PORT_NAME = 'sidepanel'
