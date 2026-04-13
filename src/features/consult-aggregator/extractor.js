/**
 * Extracts patient context from the current ezyVet page.
 *
 * Must be fully self-contained — no imports, no closed-over variables —
 * because it is injected into the page via chrome.scripting.executeScript.
 *
 * @returns {{ win_id: string, completeConsultId: string, clinicid: string,
 *             animal_id: string, patientName: string|null } | null}
 */
export function extractPatientContext() {
  // The "Complete History" button is present on animal/patient pages
  const btn = document.querySelector('[data-record-class="CompleteConsult"]')
  if (!btn) return null

  // animal_id is embedded in the button's data-passed-args JSON
  let animal_id = null
  try {
    const args = JSON.parse(btn.dataset.passedArgs || '{}')
    animal_id = args.consultdata_animal ?? null
  } catch (_) {}

  // win_id lives in a hidden input present on all authenticated ezyVet pages
  const win_id = document.querySelector('input[name="win_id"]')?.value ?? null

  // Patient name from the active consult tab label
  // Format: "1195240 - "CADENCE" CARNES (04-06-2026)"
  const labelText =
    document.querySelector('.focusedRecordTab label')?.textContent?.trim() ?? ''
  const nameMatch = labelText.match(/"([^"]+)"\s+([^\s(]+)/)
  const toTitle   = s => s.charAt(0) + s.slice(1).toLowerCase()
  const patientName = nameMatch
    ? `${toTitle(nameMatch[1])} ${toTitle(nameMatch[2])}`
    : null

  return {
    win_id,
    completeConsultId: btn.dataset.recordId,
    clinicid:          btn.dataset.recordClinicid,
    animal_id:         animal_id != null ? String(animal_id) : null,
    patientName,
  }
}
