import type {
  CalibrationModelMetrics,
  CalibrationWeights,
  ClimateDay,
  ClimateHistoryDay,
  EvidenceProfile,
  EvidenceShadow,
  FragilityDay,
  MosmixChallenger,
  ReferenceProfile,
} from './evidence'
import type {
  CalibrationChallenger,
  DataQuality,
  ForecastAnalysis,
  ForecastPassport,
  ProbabilisticDiagnostics,
  RadolanStatus,
  RunMemory,
} from './research'


export type OutlookView = '16' | '30'

export interface OutlookModelDay {
  date: string
  temperatureMin: number
  temperatureMax: number
  apparentTemperatureMin?: number | null
  apparentTemperatureMax?: number | null
  relativeHumidityMean?: number | null
  dewPointMean?: number | null
  windSpeedMean?: number | null
  precipitationProbability: number | null
  precipitation: number | null
}

export interface OutlookModel {
  id: string
  name: string
  short: string
  horizonDays: number
  daily: OutlookModelDay[]
}

export interface EnsembleDay {
  date: string
  temperatureMedian: number
  temperatureP10: number
  temperatureP90: number
  apparentTemperatureMedian?: number | null
  apparentTemperatureMaxMedian?: number | null
  relativeHumidityMedian?: number | null
  dewPointMedian?: number | null
  windSpeedMedian?: number | null
  precipitationMedian: number | null
  precipitationP10: number | null
  precipitationP90: number | null
}

export interface EnsembleModel {
  id: string
  name: string
  short: string
  memberCount: number
  daily: EnsembleDay[]
}

export interface FusionDay {
  date: string
  temperatureP10: number
  temperatureP25: number
  temperatureP50: number
  temperatureP75: number
  temperatureP90: number
  apparentTemperatureP50?: number | null
  apparentTemperatureMaxP50?: number | null
  relativeHumidityP50?: number | null
  dewPointP50?: number | null
  windSpeedP50?: number | null
  precipitationP10: number | null
  precipitationP50: number | null
  precipitationP90: number | null
  rainProbability1mm: number | null
  rainProbability10mm: number | null
  modelCount: number
  memberCount: number
}

export interface RunStabilityDay {
  date: string
  temperatureP50Shift: number
  temperatureSpreadShift: number
  rainProbability1mmShift: number | null
}

export interface RunStability {
  method: 'run-stability-v1.0.0'
  previousCapturedAt: string
  comparedDays: number
  meanAbsoluteTemperatureShift: number
  maximumAbsoluteTemperatureShift: number
  meanAbsoluteRainShift: number | null
  meanTemperatureSpreadChange: number
  daily: RunStabilityDay[]
}

export interface CalibrationStatus {
  method: 'skill-calibration-v1.0.0' | 'skill-calibration-v2.0.0'
  status: 'collecting' | 'active'
  referenceKind: 'dwd-station' | 'analysis-proxy'
  distinctDays: number
  scoredForecasts: number
  minimumDays: number
  activeBuckets: string[]
  metricsByBucket?: Record<string, Record<string, CalibrationModelMetrics>>
  weightsByBucket?: Record<string, CalibrationWeights>
  diagnostics?: ProbabilisticDiagnostics | null
  evidence?: EvidenceProfile | null
  notice: string
}

export interface OutlookFusion {
  method: 'equal-model-weighted-empirical' | 'skill-weighted-empirical'
  daily: FusionDay[]
  notice: string
}

export interface Outlook {
  runMemory?: RunMemory | null
  forecastPassport?: ForecastPassport | null
  analysis?: ForecastAnalysis | null
  dataQuality?: DataQuality | null
  calibrationChallenger?: CalibrationChallenger | null
  radolanStatus?: RadolanStatus | null
  runStability?: RunStability
  mode: 'models' | 'ensemble'
  calibration?: CalibrationStatus | null
  referenceProfile?: ReferenceProfile | null
  climateToday?: ClimateDay | null
  latestObservation?: ClimateHistoryDay | null
  evidence?: EvidenceShadow | null
  challengers?: { mosmix?: MosmixChallenger | null }
  fragility?: {
    method: 'forecast-fragility-v1.0.0'
    status: 'transparent-index'
    calibratedProbability: false
    daily: FragilityDay[]
    notice: string
  }
  horizonDays: number
  models?: OutlookModel[]
  ensembles?: EnsembleModel[]
  fusion?: OutlookFusion
  notice: string
  warnings?: string[]
  refreshedAt: string
  source: 'refresh' | 'firebase' | 'cache' | 'stale'
}
