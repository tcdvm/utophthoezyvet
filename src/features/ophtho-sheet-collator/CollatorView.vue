<template>
  <div class="flex flex-col gap-0">

    <!-- ── Helper text ─────────────────────────────────────────────────── -->
    <div class="px-4 pt-3 pb-2">
      <p class="text-xs text-base-content/60 leading-relaxed">
        Scan each ezyVet page to collect Ophtho Sheet links — results
        accumulate across pages. Once you've scanned all pages, merge the
        selected files into a single PDF.
      </p>
    </div>

    <!-- ── Scan section ───────────────────────────────────────────────── -->
    <div class="px-4 pb-3 flex flex-col gap-2">
      <button
        class="btn btn-primary btn-sm w-full"
        :disabled="state.phase === 'scanning' || state.phase === 'processing'"
        @click="scanPage"
      >
        <span v-if="state.phase === 'scanning'" class="loading loading-spinner loading-xs" />
        <svg v-else xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
        </svg>
        {{ state.phase === 'scanning' ? 'Scanning…' : 'Scan Current Page' }}
      </button>

      <!-- Scan summary line -->
      <div v-if="state.scanCount > 0" class="flex items-center justify-between text-xs text-base-content/50 px-0.5">
        <span>
          {{ state.scanCount }} {{ state.scanCount === 1 ? 'page' : 'pages' }} scanned
          <template v-if="state.lastScanAdded !== null">
            · <span :class="state.lastScanAdded > 0 ? 'text-success font-medium' : ''">
              {{ state.lastScanAdded > 0 ? `+${state.lastScanAdded} new` : 'no new matches' }}
            </span>
          </template>
        </span>
        <button
          class="btn btn-xs btn-ghost text-error/70 hover:text-error hover:bg-error/10"
          :disabled="state.phase === 'scanning' || state.phase === 'processing'"
          @click="clearResults"
        >
          Clear all
        </button>
      </div>
    </div>

    <template v-if="state.phase !== 'idle'">
      <div class="divider my-0 px-4" />

      <!-- ── Scan error ────────────────────────────────────────────────── -->
      <div v-if="state.scanError" class="px-4 pt-3">
        <div class="alert alert-error flex justify-center gap-2 py-2 px-3 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
          </svg>
          <span>{{ state.scanError }}</span>
        </div>
      </div>

      <!-- ── Empty state ───────────────────────────────────────────────── -->
      <div
        v-else-if="state.phase !== 'scanning' && state.candidates.length === 0"
        class="px-4 pt-3"
      >
        <div class="alert flex justify-center gap-2 py-2 px-3 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2z" />
          </svg>
          <span>No Ophtho Sheets found. Make sure you're viewing the correct ezyVet page.</span>
        </div>
      </div>

      <!-- ── Results list ──────────────────────────────────────────────── -->
      <template v-else-if="state.candidates.length > 0">
        <div class="px-4 pt-3 flex items-center justify-between">
          <span class="text-xs font-semibold text-base-content/70 uppercase tracking-wide">
            {{ selectedCount }} / {{ state.candidates.length }} selected
          </span>
          <div class="flex gap-1 items-center">
            <button class="btn btn-xs btn-ghost text-xs" @click="selectAll">All</button>
            <span class="text-base-content/30 self-center">·</span>
            <button class="btn btn-xs btn-ghost text-xs" @click="deselectAll">None</button>
          </div>
        </div>

        <div class="flex flex-col gap-1.5 px-4 pt-2 pb-3">
          <div
            v-for="item in state.candidates"
            :key="item.id"
            class="flex items-start gap-2.5 rounded-lg px-3 py-2.5 border cursor-pointer transition-colors select-none"
            :class="item.selected
              ? 'bg-primary/8 border-primary/30 hover:bg-primary/12'
              : 'bg-base-200 border-base-300 hover:bg-base-300'"
            @click="toggleItem(item)"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-xs checkbox-primary mt-0.5 flex-shrink-0"
              :checked="item.selected"
              @click.stop
              @change="item.selected = $event.target.checked"
            />
            <div class="flex flex-col gap-0.5 min-w-0 flex-1">
              <span
                class="text-sm font-medium leading-snug"
                :class="item.selected ? 'text-base-content' : 'text-base-content/70'"
              >
                {{ item.displayLabel }}
              </span>
              <div class="flex flex-wrap gap-1.5 mt-0.5">
                <span
                  v-if="item.detectedDate"
                  class="badge badge-xs badge-outline border-primary/40 text-primary/80"
                >
                  {{ item.detectedDate }}
                </span>
                <span
                  class="text-xs text-base-content/40 truncate max-w-[180px]"
                  :title="item.filename"
                >
                  {{ item.filename }}
                </span>
              </div>
            </div>
            <a
              :href="item.url"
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
            Output Options
          </p>
          <label class="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              class="checkbox checkbox-xs checkbox-primary mt-0.5"
              v-model="state.options.annotate"
            />
            <div class="flex flex-col gap-0.5">
              <span class="text-sm leading-tight">Annotate pages with date</span>
              <span class="text-xs text-base-content/45 leading-tight">
                Stamp each page with its date and relative age (e.g. 3/15/25 · 2 weeks ago)
              </span>
            </div>
          </label>
          <p class="text-xs text-base-content/40 mt-2.5 leading-relaxed">
            A bookmarks outline with each sheet's date is always added to the PDF
            for quick navigation in your PDF viewer.
          </p>
        </div>

        <div class="divider my-0 px-4" />

        <!-- ── Merge / download action ─────────────────────────────────── -->
        <div class="px-4 pt-3 pb-3">
          <button
            class="btn btn-success btn-sm w-full"
            :disabled="selectedCount === 0 || state.phase === 'processing'"
            @click="mergeAndDownload"
          >
            <span v-if="state.phase === 'processing'" class="loading loading-spinner loading-xs" />
            <svg v-else xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 10l5 5 5-5M12 15V3" />
            </svg>
            <template v-if="state.phase === 'processing'">
              Processing {{ state.progress.current }} of {{ state.progress.total }}…
            </template>
            <template v-else>
              Merge &amp; Download
              <span class="badge badge-xs bg-success-content/20 border-0 ml-1">
                {{ selectedCount }} {{ selectedCount === 1 ? 'file' : 'files' }}
              </span>
            </template>
          </button>

          <!-- Current file being processed -->
          <p
            v-if="state.phase === 'processing' && state.progress.filename"
            class="text-xs text-base-content/50 mt-1.5 truncate"
            :title="state.progress.filename"
          >
            {{ state.progress.filename }}
          </p>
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
          <span>Merged PDF downloaded successfully.</span>
        </div>
      </div>
    </Transition>

    <!-- ── Status: process error ──────────────────────────────────────── -->
    <Transition name="fade">
      <div v-if="state.processError" class="px-4 pb-3">
        <div class="alert alert-error flex justify-center gap-2 py-2 px-3 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
          </svg>
          <span>{{ state.processError }}</span>
        </div>
      </div>
    </Transition>

    <!-- ── Per-file failures ──────────────────────────────────────────── -->
    <div v-if="state.fileErrors.length > 0" class="px-4 pb-4">
      <div tabindex="0" class="collapse collapse-arrow border border-warning/30 bg-warning/5 rounded-lg">
        <input type="checkbox" />
        <div class="collapse-title text-xs font-semibold text-warning py-2 px-3 min-h-0">
          {{ state.fileErrors.length }} file{{ state.fileErrors.length === 1 ? '' : 's' }} could not be processed
        </div>
        <div class="collapse-content pt-0 pb-2 px-3">
          <ul class="space-y-1">
            <li
              v-for="(err, i) in state.fileErrors"
              :key="i"
              class="text-xs text-base-content/70"
            >
              <span class="font-medium">{{ err.filename }}</span>
              <span class="text-base-content/50"> — {{ err.error }}</span>
            </li>
          </ul>
        </div>
      </div>
    </div>

  </div>
</template>

<script setup>
import { reactive, computed, onMounted, onUnmounted } from 'vue'
import { MSG, PORT_NAME } from '../../shared/messaging.js'

// ── State ─────────────────────────────────────────────────────────────────────

const state = reactive({
  /** @type {'idle'|'scanning'|'scan-done'|'processing'|'done'} */
  phase: 'idle',
  /** @type {Array<import('./models.js').MatchedItem & { selected: boolean }>} */
  candidates: [],
  /** Number of Scan Current Page actions completed. */
  scanCount: 0,
  /** How many new unique items the most recent scan added (null = no scan yet). */
  lastScanAdded: null,
  scanError: '',
  processError: '',
  /** @type {import('./models.js').ProcessingError[]} */
  fileErrors: [],
  progress: { current: 0, total: 0, filename: '' },
  options: {
    annotate: true,
  },
})

const selectedCount = computed(() =>
  state.candidates.filter(c => c.selected).length
)

// ── Port connection ───────────────────────────────────────────────────────────

let port = null

function connectPort() {
  port = chrome.runtime.connect({ name: PORT_NAME })

  port.onMessage.addListener(handleServiceWorkerMessage)

  port.onDisconnect.addListener(() => {
    port = null
    // Auto-reconnect so the panel stays functional across SW restarts
    setTimeout(connectPort, 200)
  })
}

function handleServiceWorkerMessage(msg) {
  switch (msg.type) {
    case MSG.SCAN_RESULT: {
      const incoming = (msg.candidates ?? []).map(c => ({ ...c, selected: true }))
      // Deduplicate by URL — don't add items already in the list
      const existingUrls = new Set(state.candidates.map(c => c.url))
      const fresh = incoming.filter(c => !existingUrls.has(c.url))
      state.candidates.push(...fresh)
      state.lastScanAdded = fresh.length
      state.scanCount++
      state.scanError = msg.error ?? ''
      state.phase = 'scan-done'
      break
    }

    case MSG.PROCESS_PROGRESS:
      state.progress = {
        current:  msg.current,
        total:    msg.total,
        filename: msg.filename,
      }
      break

    case MSG.PROCESS_DONE:
      state.fileErrors = msg.errors ?? []
      state.phase = 'done'
      break

    case MSG.PROCESS_ERROR:
      state.processError = msg.error ?? 'An unknown error occurred.'
      state.phase = 'scan-done'
      break
  }
}

onMounted(connectPort)

onUnmounted(() => {
  port?.disconnect()
})

// ── Actions ───────────────────────────────────────────────────────────────────

function scanPage() {
  state.phase = 'scanning'
  state.scanError = ''
  state.processError = ''
  state.fileErrors = []
  port?.postMessage({ type: MSG.SCAN_PAGE })
}

function clearResults() {
  state.phase = 'idle'
  state.candidates = []
  state.scanCount = 0
  state.lastScanAdded = null
  state.scanError = ''
  state.processError = ''
  state.fileErrors = []
}

function selectAll() {
  state.candidates.forEach(c => { c.selected = true })
}

function deselectAll() {
  state.candidates.forEach(c => { c.selected = false })
}

function toggleItem(item) {
  item.selected = !item.selected
}

function mergeAndDownload() {
  state.phase = 'processing'
  state.processError = ''
  state.fileErrors = []
  state.progress = { current: 0, total: selectedCount.value, filename: '' }

  port?.postMessage({
    type:    MSG.PROCESS_PDFS,
    items:   state.candidates.filter(c => c.selected),
    options: { ...state.options },
  })
}
</script>
