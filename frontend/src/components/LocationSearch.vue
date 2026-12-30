<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { searchLocations } from '../api/weather'
import type { LocationResult } from '../types/weather'

const emit = defineEmits<{
  select: [location: LocationResult]
}>()

const query = ref('')
const results = ref<LocationResult[]>([])
const open = ref(false)
const loading = ref(false)
const error = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let controller: AbortController | undefined

const input = ref<HTMLInputElement>()
function shortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    input.value?.focus()
  }
}
function close() {
  clearTimeout(timer)
  controller?.abort()
  loading.value = false
  open.value = false
}
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => {
  close()
  window.removeEventListener('keydown', shortcut)
})
function dismiss() {
  results.value = []
  close()
  input.value?.focus()
}
function onInput() {
  close()
  results.value = []
  error.value = ''
  if (query.value.trim().length < 2) {
    return
  }
  timer = setTimeout(runSearch, 250)
}

async function runSearch() {
  controller?.abort()
  const current = new AbortController()
  controller = current
  loading.value = true
  try {
    const matches = await searchLocations(query.value.trim(), current.signal)
    if (current.signal.aborted) return
    results.value = matches
    open.value = true
  } catch (reason) {
    if (!current.signal.aborted) {
      error.value = (reason as Error).message
      open.value = true
    }
  } finally {
    if (!current.signal.aborted) loading.value = false
  }
}

function select(location: LocationResult) {
  query.value = ''
  results.value = []
  close()
  emit('select', location)
}

function locationDetail(location: LocationResult) {
  return [location.region, location.country].filter(Boolean).join(' · ')
}
</script>

<template>
  <div class="location-search" @keydown.esc="dismiss">
    <label class="search-shell">
      <span class="search-symbol" aria-hidden="true"></span>
      <span class="sr-only">Ort suchen</span>
      <input
        v-model="query"
        type="search"
        placeholder="Ort oder Postleitzahl"
        autocomplete="off"
        @input="onInput"
        @focus="results.length && (open = true)"
        ref="input"
        :aria-expanded="open"
      />
      <span v-if="loading" class="search-loader" aria-label="Suche läuft"></span>
      <kbd v-else aria-hidden="true">Ctrl K</kbd>
    </label>

    <div v-if="open" class="search-results">
      <p v-if="error" class="search-message">{{ error }}</p>
      <p v-else-if="!results.length && !loading" class="search-message">Kein passender Ort gefunden.</p>
      <button
        v-for="location in results"
        :key="location.id"
        type="button"
        @click="select(location)"
      >
        <span>{{ location.name }}</span>
        <small>{{ locationDetail(location) }}</small>
        <span aria-hidden="true">↗</span>
      </button>
    </div>
  </div>
</template>

