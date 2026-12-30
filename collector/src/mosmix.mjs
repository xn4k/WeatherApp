import { unzipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { round } from './fusion.mjs'

const BASE = 'https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations'

function array(value) {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

function values(value) {
  return String(value ?? '').trim().split(/\s+/).map((entry) => {
    if (!entry || entry === '-') return null
    const parsed = Number(entry)
    return Number.isFinite(parsed) ? parsed : null
  })
}

function average(entries) {
  const finite = entries.filter(Number.isFinite)
  return finite.length ? finite.reduce((sum, value) => sum + value, 0) / finite.length : null
}

function rounded(value) {
  return Number.isFinite(value) ? round(value, 2) : null
}

export function parseMosmixKml(xml, station, timezone) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: false,
  })
  const document = parser.parse(xml)?.kml?.Document
  const definition = document?.ExtendedData?.ProductDefinition
  const placemark = array(document?.Placemark)[0]
  if (!definition || !placemark) throw new Error('MOSMIX-KML hat kein erwartetes Produktformat.')
  if (placemark.name && String(placemark.name).trim() !== station.id) throw new Error('Falsche MOSMIX-Station.')
  const timeSteps = array(definition.ForecastTimeSteps?.TimeStep).map(String)
  const forecasts = Object.fromEntries(array(placemark.ExtendedData?.Forecast).map((forecast) => [
    forecast['@_elementName'],
    values(forecast.value),
  ]))
  const temperatures = forecasts.TTT ?? []
  const precipitation = forecasts.RR1c ?? []
  if (!timeSteps.length || !temperatures.length) throw new Error('MOSMIX liefert keine Temperatur-Zeitreihe.')

  const grouped = new Map()
  const hours = new Set()
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone })
  function group(time) {
    const date = formatter.format(time)
    if (!grouped.has(date)) grouped.set(date, { date, time, temperatures: [], precipitation: [] })
    return grouped.get(date)
  }
  timeSteps.forEach((time, index) => {
    const timestamp = Date.parse(time)
    if (!Number.isFinite(timestamp) || timestamp % 3600000 || hours.has(timestamp)) {
      throw new Error('Ungültiger oder doppelter MOSMIX-Zeitpunkt.')
    }
    hours.add(timestamp)
    const kelvin = temperatures[index]
    if (Number.isFinite(kelvin) && kelvin > 0) group(timestamp).temperatures.push(kelvin - 273.15)
    // RR1c describes the preceding hour, including the hour ending at midnight.
    const rain = precipitation[index]
    if (Number.isFinite(rain) && rain >= 0) group(timestamp - 3600000).precipitation.push(rain)
  })

  const daily = [...grouped.values()].flatMap((day) => {
    if (!day.temperatures.length) return []
    let expected = 1
    for (const step of [-3600000, 3600000]) {
      for (let t = day.time + step; formatter.format(t) === day.date; t += step) expected++
    }
    const complete = day.temperatures.length === expected
    return [{
      date: day.date,
      temperatureHours: day.temperatures.length,
      expectedHours: expected,
      temperatureMean: complete ? rounded(average(day.temperatures)) : null,
      temperatureMin: complete ? rounded(Math.min(...day.temperatures)) : null,
      temperatureMax: complete ? rounded(Math.max(...day.temperatures)) : null,
      precipitationSum: day.precipitation.length === expected
        ? rounded(day.precipitation.reduce((sum, value) => sum + value, 0)) : null,
    }]
  })
  const referencedModels = array(definition.ReferencedModel?.Model).map((model) => model['@_name']).filter(Boolean)
  return {
    method: 'dwd-mosmix-challenger-v1.0.0',
    id: 'dwd-mosmix',
    name: 'DWD MOSMIX',
    role: 'challenger',
    source: 'dwd-open-data',
    station,
    issuedAt: String(definition.IssueTime),
    referencedModels,
    horizonDays: daily.length,
    daily,
    notice: 'MOSMIX ist eine stationsbezogene, statistisch optimierte DWD-Punktprognose aus ICON und IFS und bleibt ausserhalb der ISOBAR-Fusion.',
  }
}

export async function loadMosmix(location, fetchImpl = fetch) {
  const stationId = location.mosmixStationId
  if (!stationId) return null
  const url = `${BASE}/${stationId}/kml/MOSMIX_L_LATEST_${stationId}.kmz`
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/zip', 'User-Agent': 'ISOBAR-collector/0.3' },
    signal: AbortSignal.timeout(45_000),
  })
  if (!response.ok) throw new Error(`DWD MOSMIX HTTP ${response.status}`)
  const archive = unzipSync(new Uint8Array(await response.arrayBuffer()))
  const entry = Object.entries(archive).find(([name]) => name.toLowerCase().endsWith('.kml'))
  if (!entry) throw new Error('MOSMIX-KMZ enthaelt keine KML-Datei.')
  // The product declares ISO-8859-1. Decode explicitly so station metadata is not corrupted.
  const xml = new TextDecoder('windows-1252').decode(entry[1])
  const result = parseMosmixKml(xml, {
    id: String(stationId),
    name: location.mosmixStationName ?? `MOSMIX ${stationId}`,
    attribution: 'Deutscher Wetterdienst (DWD), MOSMIX',
    license: 'CC BY 4.0',
    datasetUrl: url,
  }, location.timezone)
  const age = Date.now() - Date.parse(result.issuedAt)
  if (!Number.isFinite(age) || age < 0 || age > 12 * 3600000) throw new Error('MOSMIX-Ausgabe veraltet oder ungültig.')
  return result
}
