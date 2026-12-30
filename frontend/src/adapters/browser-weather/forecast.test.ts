import { describe, expect, it } from 'vitest'
import { consensusDays, normalizeModel, summarize } from './forecast'

function fixture() {
  const hourly = Array.from({ length: 6 }, (_, index) => '2026-03-30T0' + index + ':00')
  return {
    timezone: 'Europe/Berlin',
    current: { time: hourly[0], temperature_2m: 0, apparent_temperature: 0, relative_humidity_2m: 80,
      precipitation: 0, weather_code: 0, surface_pressure: 1010, wind_speed_10m: 0, wind_direction_10m: 0, wind_gusts_10m: 0 },
    hourly: { time: hourly, temperature_2m: [0, null], precipitation: [0], wind_speed_10m: [], wind_gusts_10m: [],
      precipitation_probability: [0, 0, null, 0, 0, 0] },
    daily: { time: ['2026-03-30', '2026-04-01'], temperature_2m_max: [0, 12], temperature_2m_min: [-2],
      precipitation_sum: [null, 0], precipitation_probability_max: [], weather_code: [null, 0],
      wind_speed_10m_max: [], wind_gusts_10m_max: [], sunrise: [], sunset: [] },
  }
}

describe('forecast gaps', () => {
  it('distinguishes zero from absent or truncated hourly observations', () => {
    const raw = fixture()
    const model = normalizeModel(raw, 'a', 'A')
    expect(model.hourly.map(point => point.temperature)).toEqual([0, null, null, null, null, null])
    expect(summarize([model])[0].nextSixHourRain).toBeNull()
    raw.hourly.precipitation_probability.fill(0)
    expect(summarize([normalizeModel(raw, 'a', 'A')])[0].nextSixHourRain).toBe(0)
  })

  it('matches calendar dates and ignores only missing measurements', () => {
    const model = normalizeModel(fixture(), 'a', 'A')
    const second = normalizeModel(fixture(), 'b', 'B')
    second.daily[1].date = '2026-03-31'
    second.daily[0].precipitation = 4
    const days = consensusDays([model, second])
    expect(days.map(day => day.precipitation)).toEqual([4, 0, 0])
    expect(days.map(day => day.weatherCode)).toEqual([null, 0, 0])
    expect(days[2].temperatureMin).toBeNull()
  })
})
