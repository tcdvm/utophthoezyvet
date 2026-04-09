<template>
  <div class="flex flex-col h-full bg-base-100">
    <!-- App Header -->
    <header class="flex-shrink-0 bg-primary text-primary-content px-4 py-3 shadow-sm">
      <div class="text-xs font-medium opacity-75 tracking-wide uppercase">
        UT Vet Ophtho ezyVet Utilities
      </div>
      <div class="text-base font-semibold leading-tight mt-0.5">
        Ophtho Sheet Collator
      </div>
    </header>

    <!-- Main Feature Content (scrollable) -->
    <main class="flex-1 overflow-y-auto">
      <CollatorView />
    </main>
  </div>
</template>

<script setup>
import CollatorView from '../features/ophtho-sheet-collator/CollatorView.vue'
</script>
