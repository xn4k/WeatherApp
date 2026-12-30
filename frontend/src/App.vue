<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { getForecast } from './api/weather'
import DailyForecast from './components/DailyForecast.vue'
import LocationSearch from './components/LocationSearch.vue'
import PaletteControl from './components/PaletteControl.vue'
import WeatherChart from './components/WeatherChart.vue'
import { usePalette } from './composables/usePalette'
import type { Forecast, LocationResult } from './types/weather'
import { formatTime, formatUpdated, weatherLabel, windDirection } from './lib/weather'

const LongRangeLab = defineAsyncComponent(() => import('./components/LongRangeLab.vue'))
const offline = ref(!navigator.onLine)
function connectionChanged() {
  offline.value = !navigator.onLine
  if (!offline.value) loadForecast()
}

const { current: palette, automatic: automaticPalette, palettes, nextPalette, toggleAutomatic } =
  usePalette()

const defaultLocation: LocationResult = {
  id: 0,
  name: 'Köln',
  region: 'Nordrhein-Westfalen',
  country: 'Deutschland',
  latitude: 50.9991,
  longitude: 7.0387,
  timezone: 'Europe/Berlin',
}

const location = ref(defaultLocation)
const forecast = ref<Forecast | null>(null)
const loading = ref(true)
const error = ref('')
let controller: AbortController | undefined

const locationLine = computed(() =>
  [location.value.region, location.value.country].filter(Boolean).join(' · '),
)

const palettePosition = computed(
  () => palettes.findIndex((item) => item.id === palette.value.id) + 1,
)

const highs = computed(() => forecast.value?.modelSummaries.map(model => model.todayMax) ?? [])
const agreementText = computed(() => {
  const value = forecast.value?.consensus.agreement
  if (value === 'hoch') return 'Die Modelle liegen eng beieinander.'
  if (value === 'mittel') return 'Die Modelle zeigen erkennbare Unterschiede.'
  return 'Die Modellspanne ist groß; die Prognose ist unsicher.'
})

async function loadForecast() {
  controller?.abort()
  const current = new AbortController()
  controller = current
  loading.value = true
  error.value = ''
  try {
    const result = await getForecast(
      location.value.latitude,
      location.value.longitude,
      location.value.name,
      AbortSignal.any([current.signal, AbortSignal.timeout(18000)]),
    )
    if (!current.signal.aborted) forecast.value = result
  } catch (reason) {
    if (!current.signal.aborted) {
      error.value = (reason as Error).name === 'TimeoutError'
        ? 'Zeitlimit überschritten. Bitte erneut versuchen.' : (reason as Error).message
    }
  } finally {
    if (!current.signal.aborted) loading.value = false
  }
}

function selectLocation(value: LocationResult) {
  forecast.value = null
  location.value = value
  loadForecast()
}

onMounted(() => {
  window.addEventListener('online', connectionChanged)
  window.addEventListener('offline', connectionChanged)
  loadForecast()
})
onBeforeUnmount(() => {
  controller?.abort()
  window.removeEventListener('online', connectionChanged)
  window.removeEventListener('offline', connectionChanged)
})
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <a href="/" class="brand" aria-label="ISOBAR Startseite">
        <span class="brand-mark"><i></i><i></i><i></i></span>
        <span>ISOBAR</span>
      </a>
      <p class="claim"><span></span>Daten statt Drama</p>
      <PaletteControl
        :palette="palette"
        :automatic="automaticPalette"
        :position="palettePosition"
        :total="palettes.length"
        @next="nextPalette"
        @toggle="toggleAutomatic"
      />
      <LocationSearch @select="selectLocation" />
    </header>

    <main>
      <p v-if="offline || (error && forecast)" class="forecast-alert" role="status">
        {{ offline ? 'Offline · Die Verbindung wird automatisch erneut geprüft.' : 'Aktualisierung fehlgeschlagen · ' + error }}
        {{ forecast ? 'Angezeigt wird der letzte verfügbare Stand.' : '' }}
      </p>
      <div v-if="loading && !forecast" role="status" class="loading-state">
        <span class="loading-orbit"></span>
        <p>Modelldaten für {{ location.name }} werden abgeglichen</p>
        <small>ICON · IFS · GFS</small>
      </div>

      <section v-else-if="error && !forecast" role="alert" class="error-state">
        <p class="eyebrow">Keine belastbaren Daten</p>
        <h1>Für {{ location.name }} sind gerade keine Daten verfügbar.</h1>
        <p>{{ error }}</p>
        <button type="button" @click="loadForecast">Erneut versuchen</button>
      </section>

      <template v-else-if="forecast">
        <section class="current-section">
          <div class="location-heading">
            <p class="eyebrow">Aktuelle Modelllage</p>
            <h1>{{ location.name }}</h1>
            <p>{{ locationLine }}</p>
          </div>

          <div class="current-reading">
            <span class="temperature">{{ forecast.current.temperature.toFixed(1) }}<sup>°C</sup></span>
            <div>
              <strong>{{ weatherLabel(forecast.current.weatherCode) }}</strong>
              <span>Gefühlt {{ forecast.current.apparentTemperature.toFixed(1) }} °C</span>
            </div>
          </div>

          <div class="data-status">
            <span :class="{ stale: forecast.stale || offline || error }">
              {{ forecast.stale || offline || error ? 'Datenstand' : 'Aktualisiert' }}
            </span>
            <strong>{{ formatUpdated(forecast.updatedAt) }} Uhr</strong>
            <button type="button" :disabled="loading" @click="loadForecast">
              {{ loading ? 'Lädt …' : 'Neu laden' }}
            </button>
          </div>
        </section>

        <div class="forecast-range" role="group" aria-label="Modellvergleich für heute">
          <strong>Heute · Hoch {{ forecast.consensus.todayMax.toFixed(1) }} °C</strong>
          <span v-if="highs.length > 1">{{ highs.length }} Modelle · {{ Math.min(...highs).toFixed(1) }} bis {{ Math.max(...highs).toFixed(1) }} °C</span>
          <span v-else>Nur ein Modell verfügbar</span>
          <span>{{ highs.length > 1 ? agreementText : 'Kein Modellvergleich möglich.' }}</span>
        </div>

        <section class="facts-grid" aria-label="Aktuelle Wetterwerte">
          <article>
            <span>Luftfeuchte</span>
            <strong>{{ Math.round(forecast.current.humidity) }}<small>%</small></strong>
            <i :style="{ '--fill': `${forecast.current.humidity}%` }"></i>
          </article>
          <article>
            <span>Wind</span>
            <strong>{{ Math.round(forecast.current.windSpeed) }}<small>km/h</small></strong>
            <p>{{ windDirection(forecast.current.windDirection) }} · Böen {{ Math.round(forecast.current.windGusts) }}</p>
          </article>
          <article>
            <span>Luftdruck</span>
            <strong>{{ Math.round(forecast.current.pressure) }}<small>hPa</small></strong>
            <p>Am Standort, nicht auf Meereshöhe</p>
          </article>
          <article>
            <span>Sonne</span>
            <strong>{{ formatTime(forecast.daily[0]?.sunset) }}<small>Untergang</small></strong>
            <p>Aufgang {{ formatTime(forecast.daily[0]?.sunrise) }}</p>
          </article>
        </section>

        <WeatherChart :models="forecast.models" :current-time="forecast.current.time" />

        <section class="model-panel panel">
          <div class="model-intro">
            <p class="eyebrow">Einordnung, keine Schlagzeile</p>
            <h2>Was die Modelle tatsächlich sagen</h2>
            <p v-if="highs.length > 1">
              Erwartete Höchsttemperatur heute
              <strong>{{ forecast.consensus.todayMax.toFixed(1) }} °C</strong>.
              Die Modellspanne beträgt
              <strong>{{ forecast.consensus.maxSpread.toFixed(1) }} K</strong>.
              {{ agreementText }}
            </p>
            <p>Regen 6 h · Median der stündlichen Wahrscheinlichkeiten ab der aktuellen Stunde</p>
          </div>
          <div v-if="highs.length > 1" class="agreement">
            <span>Übereinstimmung</span>
            <strong>{{ forecast.consensus.agreement }}</strong>
            <div class="agreement-scale">
              <i :class="{ active: forecast.consensus.agreement === 'niedrig' }"></i>
              <i :class="{ active: forecast.consensus.agreement === 'mittel' }"></i>
              <i :class="{ active: forecast.consensus.agreement === 'hoch' }"></i>
            </div>
          </div>
          <div class="model-table">
            <div class="table-head">
              <span>Modell</span><span>Tief</span><span>Hoch</span><span>Regen 6 h</span>
            </div>
            <div v-for="model in forecast.modelSummaries" :key="model.id">
              <strong>{{ model.label }}</strong>
              <span>{{ model.todayMin.toFixed(1) }}°</span>
              <span>{{ model.todayMax.toFixed(1) }}°</span>
              <span>{{ model.nextSixHourRain == null ? '—' : Math.round(model.nextSixHourRain) + '%' }}</span>
            </div>
          </div>
        </section>

        <LongRangeLab
          :key="`${forecast.coordinates.latitude}:${forecast.coordinates.longitude}`"
          :latitude="forecast.coordinates.latitude"
          :longitude="forecast.coordinates.longitude"
        />

        <DailyForecast :days="forecast.daily" />

        <footer>
          <div class="brand footer-brand">
            <span class="brand-mark"><i></i><i></i><i></i></span>
            <span>ISOBAR</span>
          </div>
          <p>Wettermodelle und Geodaten: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>. Prognosen sind keine Messwerte.</p>
          <p>Keine Werbung. Keine Panik. Nur die Lage.</p>
        </footer>
      </template>
    </main>
  </div>
</template>

