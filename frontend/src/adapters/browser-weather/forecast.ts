import type {
  DailyPoint,
  Forecast,
  LocationResult,
  ModelForecast,
  ModelSummary,
} from '../../types/weather'
import {
  at,
  cached,
  fetchJSON,
  FORECAST_URL,
  GEOCODING_URL,
  median,
  queryURL,
  round1,
} from './shared'

interface RawForecast {
  timezone: string
  current: {
    time: string
    temperature_2m: number
    apparent_temperature: number
    relative_humidity_2m: number
    precipitation: number
    weather_code: number
    surface_pressure: number
    wind_speed_10m: number
    wind_direction_10m: number
    wind_gusts_10m: number
  }
  hourly: {
    time: string[]
    temperature_2m: (number | null)[]
    precipitation_probability: (number | null)[]
    precipitation: (number | null)[]
    wind_speed_10m: (number | null)[]
    wind_gusts_10m: (number | null)[]
  }
  daily: {
    time: string[]
    weather_code: (number | null)[]
    temperature_2m_max: (number | null)[]
    temperature_2m_min: (number | null)[]
    precipitation_probability_max: (number | null)[]
    precipitation_sum: (number | null)[]
    wind_speed_10m_max: (number | null)[]
    wind_gusts_10m_max: (number | null)[]
    sunrise: string[]
    sunset: string[]
  }
}

const modelDefinitions = [
  { id: 'icon_seamless', label: 'ICON' },
  { id: 'ecmwf_ifs025', label: 'IFS' },
  { id: 'gfs_seamless', label: 'GFS' },
] as const

function modelURL(latitude: number, longitude: number, model: string) {
  return queryURL(FORECAST_URL, {
    latitude: latitude.toFixed(5),
    longitude: longitude.toFixed(5),
    models: model,
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset',
    timezone: 'auto',
    forecast_days: 10,
  })
}

function measurement(values: (number | null)[] | undefined, index: number) {
  const value = values?.[index]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function optionalMedian(values: (number | null)[]) {
  const valid = values.filter((value): value is number => Number.isFinite(value))
  return valid.length ? median(valid) : null
}

export function normalizeModel(raw: RawForecast, id: string, label: string): ModelForecast {
  if (!raw.current?.time || !raw.daily?.time?.length || !raw.hourly?.time?.length ||
      raw.current.time.slice(0, 10) !== raw.daily.time[0] ||
      ![raw.current.temperature_2m, raw.current.apparent_temperature, raw.current.relative_humidity_2m,
        raw.current.precipitation, raw.current.weather_code, raw.current.surface_pressure,
        raw.current.wind_speed_10m, raw.current.wind_direction_10m, raw.current.wind_gusts_10m,
        raw.daily.temperature_2m_max?.[0], raw.daily.temperature_2m_min?.[0]].every(Number.isFinite)) {
    throw new Error('Unvollständige Modellwerte.')
  }
  return {
    id,
    label,
    current: {
      time: raw.current.time,
      temperature: raw.current.temperature_2m,
      apparentTemperature: raw.current.apparent_temperature,
      humidity: raw.current.relative_humidity_2m,
      pressure: raw.current.surface_pressure,
      precipitation: raw.current.precipitation,
      windSpeed: raw.current.wind_speed_10m,
      windGusts: raw.current.wind_gusts_10m,
      windDirection: raw.current.wind_direction_10m,
      weatherCode: raw.current.weather_code,
    },
    hourly: raw.hourly.time.map((time, index) => ({
      time,
      temperature: measurement(raw.hourly.temperature_2m, index),
      precipitationProbability: measurement(raw.hourly.precipitation_probability, index),
      precipitation: measurement(raw.hourly.precipitation, index),
      windSpeed: measurement(raw.hourly.wind_speed_10m, index),
      windGusts: measurement(raw.hourly.wind_gusts_10m, index),
    })),
    daily: raw.daily.time.map((date, index) => ({
      date,
      weatherCode: measurement(raw.daily.weather_code, index),
      temperatureMax: measurement(raw.daily.temperature_2m_max, index),
      temperatureMin: measurement(raw.daily.temperature_2m_min, index),
      precipitationProbability: measurement(raw.daily.precipitation_probability_max, index),
      precipitation: measurement(raw.daily.precipitation_sum, index),
      windSpeedMax: measurement(raw.daily.wind_speed_10m_max, index),
      windGustsMax: measurement(raw.daily.wind_gusts_10m_max, index),
      sunrise: at(raw.daily.sunrise, index, ''),
      sunset: at(raw.daily.sunset, index, ''),
    })),
  }
}

export function summarize(models: ModelForecast[]): ModelSummary[] {
  return models.flatMap((model) => {
    const today = model.daily[0]
    if (today?.temperatureMin == null || today.temperatureMax == null) return []
    const rain = model.hourly.filter(point => point.time.slice(0, 13) >= model.current.time.slice(0, 13))
      .slice(0, 6).map(point => point.precipitationProbability).filter((value): value is number => value !== null)
    return [{
      id: model.id,
      label: model.label,
      todayMax: today.temperatureMax,
      todayMin: today.temperatureMin,
      nextSixHourRain: rain.length === 6 ? median(rain) : null,
    }]
  })
}

function mode(values: number[]) {
  if (!values.length) return null
  const counts = new Map<number, number>()
  let selected = 0
  let best = 0
  values.forEach((value) => {
    const count = (counts.get(value) ?? 0) + 1
    counts.set(value, count)
    if (count > best) {
      selected = value
      best = count
    }
  })
  return selected
}

export function consensusDays(models: ModelForecast[]): DailyPoint[] {
  const dates = [...new Set(models.flatMap(model => model.daily.map(day => day.date)))].sort()
  return dates.map(date => {
    const points = models.flatMap(model => model.daily.filter(day => day.date === date))
    const sample = points[0]
    return {
      ...sample,
      temperatureMax: optionalMedian(points.map((point) => point.temperatureMax)),
      temperatureMin: optionalMedian(points.map((point) => point.temperatureMin)),
      precipitationProbability: optionalMedian(points.map((point) => point.precipitationProbability)),
      precipitation: optionalMedian(points.map((point) => point.precipitation)),
      windSpeedMax: optionalMedian(points.map((point) => point.windSpeedMax)),
      windGustsMax: optionalMedian(points.map((point) => point.windGustsMax)),
      weatherCode: mode(points.map((point) => point.weatherCode).filter((value): value is number => value !== null)),
    }
  })
}

export async function getBrowserForecast(
  latitude: number,
  longitude: number,
  name: string,
  signal?: AbortSignal,
): Promise<Forecast> {
  return cached(`forecast-v2:${latitude.toFixed(4)}:${longitude.toFixed(4)}:${name}`, 10 * 60_000, async () => {
    const outcomes = await Promise.allSettled(
      modelDefinitions.map(async (definition) => {
        const raw = await fetchJSON<RawForecast>(
          modelURL(latitude, longitude, definition.id),
          signal,
        )
        return { raw, model: normalizeModel(raw, definition.id, definition.label) }
      }),
    )
    const available = outcomes.flatMap((outcome) => outcome.status === 'fulfilled' ? [outcome.value] : [])
    if (!available.length) throw new Error('Die Wettermodelle sind momentan nicht erreichbar.')

    const models = available.map((item) => item.model)
    const summaries = summarize(models)
    const maxes = summaries.map((item) => item.todayMax)
    const mins = summaries.map((item) => item.todayMin)
    const spread = Math.max(...maxes) - Math.min(...maxes)
    return {
      location: name,
      coordinates: { latitude, longitude },
      timezone: available[0].raw.timezone,
      updatedAt: new Date().toISOString(),
      stale: false,
      current: models[0].current,
      models,
      daily: consensusDays(models),
      modelSummaries: summaries,
      consensus: {
        todayMax: median(maxes),
        todayMin: median(mins),
        maxSpread: round1(spread),
        agreement: spread > 4 ? 'niedrig' : spread > 2 ? 'mittel' : 'hoch',
        rainProbability: optionalMedian(summaries.map((item) => item.nextSixHourRain)),
      },
    }
  })
}

interface GeocodingResponse {
  results?: Array<{
    id: number
    name: string
    admin1?: string
    country: string
    latitude: number
    longitude: number
    timezone: string
  }>
}

export async function searchBrowserLocations(query: string, signal?: AbortSignal): Promise<LocationResult[]> {
  if (query.trim().length < 2) throw new Error('Bitte mindestens zwei Zeichen eingeben.')
  const raw = await fetchJSON<GeocodingResponse>(
    queryURL(GEOCODING_URL, {
      name: query.trim(),
      count: 7,
      language: 'de',
      format: 'json',
    }),
    signal,
  )
  return (raw.results ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    region: item.admin1 ?? '',
    country: item.country,
    latitude: item.latitude,
    longitude: item.longitude,
    timezone: item.timezone,
  }))
}
