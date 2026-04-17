<template>
  <div class="flex flex-col gap-0">

    <!-- ── Helper text ─────────────────────────────────────────────────── -->
    <div class="px-4 pt-3 pb-2">
      <p class="text-xs text-base-content/60 leading-relaxed">
        Automatically fetches all ophtho consults for the current patient,
        including assessments, plans, and ophtho sheet attachments.
      </p>
    </div>

    <!-- ── Idle / Fetch button ─────────────────────────────────────────── -->
    <div class="px-4 pb-3">
      <button
        class="btn btn-primary btn-sm w-full"
        :disabled="state.phase === 'fetching' || state.phase === 'generating'"
        @click="fetchConsults"
      >
        <span v-if="state.phase === 'fetching'" class="loading loading-spinner loading-xs" />
        <svg v-else xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
        {{ state.phase === 'fetching' ? state.fetchProgress.message || 'Fetching…' : 'Fetch Patient Consults' }}
      </button>
    </div>

    <template v-if="state.phase !== 'idle'">
      <div class="divider my-0 px-4" />

      <!-- ── Fetch error ──────────────────────────────────────────────── -->
      <div v-if="state.error" class="px-4 pt-3">
        <div class="alert alert-error flex justify-center gap-2 py-2 px-3 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
          </svg>
          <span>{{ state.error }}</span>
        </div>
      </div>

      <!-- ── Patient + consult list ───────────────────────────────────── -->
      <template v-else-if="state.phase === 'ready' || state.phase === 'generating' || state.phase === 'done'">

        <!-- Patient header -->
        <div class="px-4 pt-3 pb-1 flex items-center justify-between">
          <div>
            <span class="text-sm font-semibold text-base-content">
              {{ state.patient.patientName ?? 'Unknown Patient' }}
            </span>
            <span class="text-xs text-base-content/50 ml-2">
              {{ state.consults.length }} ophtho consult{{ state.consults.length === 1 ? '' : 's' }}
            </span>
          </div>
          <button
            class="btn btn-xs btn-ghost"
            :disabled="state.phase === 'generating'"
            @click="fetchConsults"
          >
            Refresh
          </button>
        </div>

        <!-- Select all / none -->
        <div class="px-4 pb-1 flex items-center justify-between">
          <span class="text-xs font-semibold text-base-content/70 uppercase tracking-wide">
            {{ selectedCount }} / {{ state.consults.length }} selected
          </span>
          <div class="flex gap-1 items-center">
            <button class="btn btn-xs btn-ghost text-xs" @click="selectAll">All</button>
            <span class="text-base-content/30 self-center">·</span>
            <button class="btn btn-xs btn-ghost text-xs" @click="deselectAll">None</button>
          </div>
        </div>

        <!-- Consult list -->
        <div class="flex flex-col gap-1.5 px-4 pt-1 pb-3">
          <div
            v-for="c in state.consults"
            :key="c.internalConsultId"
            class="flex items-start gap-2.5 rounded-lg px-3 py-2.5 border cursor-pointer transition-colors select-none"
            :class="c.selected
              ? 'bg-primary/8 border-primary/30 hover:bg-primary/12'
              : 'bg-base-200 border-base-300 hover:bg-base-300'"
            @click="c.selected = !c.selected"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-xs checkbox-primary mt-0.5 flex-shrink-0"
              :checked="c.selected"
              @click.stop
              @change="c.selected = $event.target.checked"
            />
            <div class="flex flex-col gap-1 min-w-0 flex-1">
              <span class="text-sm font-medium leading-snug"
                :class="c.selected ? 'text-base-content' : 'text-base-content/70'">
                {{ formatDate(c.date) }}
              </span>
              <div class="flex flex-wrap gap-1">
                <span class="badge badge-xs"
                  :class="c.assessment?.length ? 'badge-success' : 'badge-ghost text-base-content/30'">
                  Assessment
                </span>
                <span class="badge badge-xs"
                  :class="c.plan?.length ? 'badge-success' : 'badge-ghost text-base-content/30'">
                  Plan
                </span>
                <span class="badge badge-xs"
                  :class="c.ophthoAttachment ? 'badge-success' : 'badge-ghost text-base-content/30'">
                  Ophtho Sheet
                </span>
              </div>
            </div>
            <a
              v-if="c.ophthoAttachment"
              :href="c.ophthoAttachment.url"
              target="_blank"
              @click.stop
              class="flex-shrink-0 opacity-30 hover:opacity-80 transition-opacity text-base-content"
              title="Open PDF in new tab"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
          </div>
        </div>

        <div class="divider my-0 px-4" />

        <!-- ── Output options ─────────────────────────────────────────── -->
        <div class="px-4 pt-3 pb-2">
          <p class="text-xs font-semibold text-base-content/70 uppercase tracking-wide mb-2">
            Include in Output
          </p>
          <div class="flex flex-col gap-1.5">
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" class="checkbox checkbox-xs checkbox-primary"
                v-model="state.options.includeAssessment" />
              <span class="text-sm">Assessment</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" class="checkbox checkbox-xs checkbox-primary"
                v-model="state.options.includePlan" />
              <span class="text-sm">Plan</span>
            </label>
          </div>
        </div>

        <div class="divider my-0 px-4" />

        <!-- ── Generate button ────────────────────────────────────────── -->
        <div class="px-4 pt-3 pb-3">
          <button
            class="btn btn-success btn-sm w-full"
            :disabled="selectedCount === 0 || state.phase === 'generating'"
            @click="generate"
          >
            <span v-if="state.phase === 'generating'" class="loading loading-spinner loading-xs" />
            <svg v-else xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 10l5 5 5-5M12 15V3" />
            </svg>
            <template v-if="state.phase === 'generating'">
              Generating…
            </template>
            <template v-else>
              Generate PDF
              <span class="badge badge-xs bg-success-content/20 border-0 ml-1">
                {{ selectedCount }} {{ selectedCount === 1 ? 'consult' : 'consults' }}
              </span>
            </template>
          </button>
        </div>
      </template>
    </template>

    <!-- ── Status: done ───────────────────────────────────────────────── -->
    <Transition name="fade">
      <div v-if="state.phase === 'done'" class="px-4 pb-3">
        <div class="alert alert-success flex justify-center gap-2 py-2 px-3 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
          </svg>
          <span>PDF downloaded successfully.</span>
        </div>
      </div>
    </Transition>

  </div>
</template>

<script setup>
import { reactive, computed } from 'vue'
import { MSG, PORT_NAME } from '../../shared/messaging.js'
// MSG.GENERATE_CONSULTS / GENERATE_PROGRESS / GENERATE_DONE / GENERATE_ERROR used below

// ── State ─────────────────────────────────────────────────────────────────────

const state = reactive({
  /** @type {'idle'|'fetching'|'ready'|'generating'|'done'|'error'} */
  phase: 'idle',
  patient: null,
  fetchProgress: { message: '' },
  /** @type {Array<{internalConsultId, displayedConsultId, date, assessment, plan, ophthoAttachment, selected}>} */
  consults: [],
  options: {
    includeAssessment: true,
    includePlan:       true,
  },
  error: '',
  fileErrors: [],
})

const selectedCount = computed(() => state.consults.filter(c => c.selected).length)

// ── Port connection ───────────────────────────────────────────────────────────

let port = null
let currentFetchId = null

function getPort() {
  if (port) return port
  port = chrome.runtime.connect({ name: PORT_NAME })
  port.onMessage.addListener(handleMessage)
  port.onDisconnect.addListener(() => { port = null })
  return port
}

function handleMessage(msg) {
  switch (msg.type) {
    case MSG.FETCH_PROGRESS:
      state.fetchProgress.message = msg.message ?? ''
      break

    case MSG.FETCH_DONE:
      if (msg.fetchId !== currentFetchId) break
      state.consults = (msg.consults ?? []).map(c => ({ ...c, selected: true }))
      state.patient  = msg.patient ?? null
      state.phase    = 'ready'
      break

    case MSG.FETCH_ERROR:
      if (msg.fetchId !== currentFetchId) break
      state.error = msg.error ?? 'An unknown error occurred.'
      state.phase = 'error'
      break

    case MSG.GENERATE_PROGRESS:
      state.fetchProgress.message = `Generating ${msg.current} of ${msg.total}…`
      break

    case MSG.GENERATE_DONE:
      state.fileErrors = msg.errors ?? []
      state.phase = 'done'
      break

    case MSG.GENERATE_ERROR:
      state.error = msg.error ?? 'An unknown error occurred.'
      state.phase = 'ready'
      break
  }
}

// ── Actions ───────────────────────────────────────────────────────────────────

function fetchConsults() {
  currentFetchId = `fetch-${Date.now()}-${Math.random()}`
  state.phase    = 'fetching'
  state.error    = ''
  state.consults = []
  state.patient  = null
  state.fetchProgress.message = 'Detecting patient…'
  getPort().postMessage({ type: MSG.FETCH_CONSULTS, fetchId: currentFetchId })
}

function selectAll()   { state.consults.forEach(c => { c.selected = true  }) }
function deselectAll() { state.consults.forEach(c => { c.selected = false }) }

function generate() {
  state.phase = 'generating'
  state.error = ''
  state.fetchProgress.message = 'Starting…'
  getPort().postMessage({
    type:     MSG.GENERATE_CONSULTS,
    consults: state.consults.filter(c => c.selected),
    options:  { ...state.options },
    patient:  { ...state.patient },
  })
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(dateStr) {
  if (!dateStr) return '—'
  // MM-DD-YYYY (ezyVet note date: "04-06-2026 2:56:22am")
  let m = dateStr.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})/)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${+m[1]}/${+m[2]}/${y.slice(-2)}` }
  // MM.DD.YY (ophtho sheet filename: "04.09.26")
  m = dateStr.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${+m[1]}/${+m[2]}/${y.slice(-2)}` }
  // MM/DD/YYYY
  m = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (m) { return `${+m[1]}/${+m[2]}/${m[3].slice(-2)}` }
  return dateStr
}
</script>
