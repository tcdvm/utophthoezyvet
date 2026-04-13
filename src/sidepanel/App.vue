<template>
  <div class="flex flex-col h-full bg-base-100">

    <!-- App Header -->
    <header class="flex-shrink-0 bg-primary text-primary-content px-4 py-3 shadow-sm">
      <div class="text-xs font-medium opacity-75 tracking-wide uppercase">
        UT Vet Ophtho ezyVet Utilities
      </div>
    </header>

    <!-- Accordion body -->
    <main class="flex-1 overflow-y-auto">

      <!-- ── Ophtho Consult Aggregator ────────────────────────────────── -->
      <div class="border-b border-base-300">
        <button
          class="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-base-200 transition-colors"
          @click="toggle('aggregator')"
        >
          <span class="text-sm font-semibold text-base-content">Ophtho Consult Aggregator</span>
          <svg
            xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-base-content/50 transition-transform"
            :class="open === 'aggregator' ? 'rotate-180' : ''"
            fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        <div v-show="open === 'aggregator'">
          <ConsultAggregatorView />
        </div>
      </div>

      <!-- ── Ophtho Sheet Collator ─────────────────────────────────────── -->
      <div class="border-b border-base-300">
        <button
          class="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-base-200 transition-colors"
          @click="toggle('collator')"
        >
          <span class="text-sm font-semibold text-base-content">Ophtho Sheet Collator</span>
          <svg
            xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-base-content/50 transition-transform"
            :class="open === 'collator' ? 'rotate-180' : ''"
            fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        <div v-show="open === 'collator'">
          <CollatorView />
        </div>
      </div>

    </main>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import CollatorView          from '../features/ophtho-sheet-collator/CollatorView.vue'
import ConsultAggregatorView from '../features/consult-aggregator/ConsultAggregatorView.vue'

const open = ref('aggregator')

function toggle(section) {
  open.value = open.value === section ? null : section
}
</script>
