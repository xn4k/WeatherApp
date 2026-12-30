import { round } from './fusion.mjs'

export const STABILITY_VERSION = 'run-stability-v1.0.0'

export function compareFusionRuns(previousOutlook, currentOutlook) {
  const previousDays = previousOutlook?.fusion?.daily
  const currentDays = currentOutlook?.fusion?.daily
  if (!Array.isArray(previousDays) || !Array.isArray(currentDays)) return null

  const previousByDate = new Map(previousDays.map((day) => [day.date, day]))
  const daily = currentDays.flatMap((day) => {
    const previous = previousByDate.get(day.date)
    if (!previous) return []
    return [{
      date: day.date,
      temperatureP50Shift: round(day.temperatureP50 - previous.temperatureP50),
      temperatureSpreadShift: round(
        (day.temperatureP90 - day.temperatureP10) -
        (previous.temperatureP90 - previous.temperatureP10),
      ),
      rainProbability1mmShift: [day.rainProbability1mm, previous.rainProbability1mm].every(Number.isFinite)
        ? round(day.rainProbability1mm - previous.rainProbability1mm) : null,
    }]
  })
  if (!daily.length) return null

  const rainShifts = daily.map(day => day.rainProbability1mmShift).filter(Number.isFinite)
  const absoluteTemperatureShifts = daily.map((day) => Math.abs(day.temperatureP50Shift))
  return {
    method: STABILITY_VERSION,
    previousCapturedAt: previousOutlook.refreshedAt,
    comparedDays: daily.length,
    meanAbsoluteTemperatureShift: round(
      absoluteTemperatureShifts.reduce((sum, value) => sum + value, 0) / daily.length,
    ),
    maximumAbsoluteTemperatureShift: round(Math.max(...absoluteTemperatureShifts)),
    meanAbsoluteRainShift: rainShifts.length
      ? round(rainShifts.reduce((sum, shift) => sum + Math.abs(shift), 0) / rainShifts.length) : null,
    meanTemperatureSpreadChange: round(
      daily.reduce((sum, day) => sum + day.temperatureSpreadShift, 0) / daily.length,
    ),
    daily,
  }
}
