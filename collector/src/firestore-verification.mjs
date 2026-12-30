import { FieldValue } from '@google-cloud/firestore'
import { CALIBRATION_VERSION, aggregateSkill, publicCalibration } from './calibration.mjs'
import { completedReferenceDates } from './reference.mjs'
import { bestReferences } from './reference-layer.mjs'
import { calendarLeadDays, scoreForecastRun, VERIFICATION_METHOD } from './verification.mjs'
import { SKILL_ALGORITHM_VERSION } from './skill-fusion.mjs'
import { enrichReferencesWithRadolan } from './radolan.mjs'

const RECENT_RUN_LIMIT = 160
const SCORE_WINDOW_LIMIT = 3000
const WRITE_BATCH_LIMIT = 400

function chunks(values, size) {
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) => (
    values.slice(index * size, (index + 1) * size)
  ))
}

async function commitSets(database, sets) {
  for (const group of chunks(sets, WRITE_BATCH_LIMIT)) {
    const batch = database.batch()
    group.forEach(({ reference, data, options }) => {
      if (options) batch.set(reference, data, options)
      else batch.set(reference, data)
    })
    await batch.commit()
  }
}

export async function loadCalibration(database, locationId) {
  if (!database) return null
  const snapshot = await database
    .collection('publicWeather').doc(locationId)
    .collection('calibration').doc('current')
    .get()
  const profile = snapshot.data()
  return profile?.method === CALIBRATION_VERSION ? profile : null
}

// Keep proxy data in references only. Re-evaluate late or corrected observations.
export function measuredReference(reference) {
  if ((reference.variableSources?.temperature ?? reference.source) !== 'dwd-cdc') return null
  const window = reference.rainWindow
  const measuredRain = reference.variableSources?.precipitation === 'dwd-cdc-rws10'
    && window?.expected > 0 && window.count === window.expected && Number.isFinite(window.sum)
    && reference.precipitationSum === window.sum
  return { ...reference, precipitationSum: measuredRain ? reference.precipitationSum : null }
}

async function currentScorePaths(database, candidates) {
  const references = candidates.map(candidate => candidate.scoreRef)
  const expected = new Map(candidates.map(candidate => [candidate.scoreRef.path, candidate.reference]))
  const paths = new Set()
  for (const group of chunks(references, 100)) {
    const snapshots = await database.getAll(...group)
    for (const snapshot of snapshots) {
      const score = snapshot.data()
      const reference = expected.get(snapshot.ref.path)
      if (score?.method === VERIFICATION_METHOD && score.reference.stationId === reference.station.id
          && score.reference.temperatureMean === reference.temperatureMean
          && score.reference.precipitationSum === reference.precipitationSum) paths.add(snapshot.ref.path)
    }
  }
  return paths
}

async function scoreDueForecasts(database, location, references) {
  if (!references.length) return 0
  const locationRef = database.collection('publicWeather').doc(location.id)
  const runsSnapshot = await locationRef.collection('runs')
    .orderBy('capturedAt', 'desc')
    .limit(RECENT_RUN_LIMIT)
    .get()
  const candidates = runsSnapshot.docs.flatMap((document) => {
    const run = { id: document.id, ...document.data() }
    // Older runs can contain partial MOSMIX days and zero-filled rain gaps.
    if (run.algorithmVersion !== SKILL_ALGORITHM_VERSION) return []
    const dates = new Set(run.outlook?.fusion?.daily?.map((day) => day.date) ?? [])
    return references.flatMap((reference) => {
      if (!dates.has(reference.date) || !(calendarLeadDays(run.capturedAt, reference.date, location.timezone) > 0)) return []
      const scoreRef = locationRef.collection('verification')
        .doc(`${run.id}_${reference.date.replaceAll('-', '')}`)
      return [{ run, runRef: document.ref, reference, scoreRef }]
    })
  })

  const existing = await currentScorePaths(database, candidates)
  const due = candidates.filter((candidate) => !existing.has(candidate.scoreRef.path))
  const dueByRun = new Map()
  for (const candidate of due) {
    const grouped = dueByRun.get(candidate.run.id) ?? []
    grouped.push(candidate)
    dueByRun.set(candidate.run.id, grouped)
  }
  const sets = []

  for (const candidatesForRun of dueByRun.values()) {
    const [{ run, runRef }] = candidatesForRun
    const modelsSnapshot = await runRef.collection('models').get()
    const models = modelsSnapshot.docs.map((document) => document.data())
    for (const candidate of candidatesForRun) {
      const score = scoreForecastRun(run, models, candidate.reference, location.timezone)
      if (score) sets.push({ reference: candidate.scoreRef, data: score })
    }
  }
  await commitSets(database, sets)
  return sets.length
}

async function aggregateStoredScores(database, locationRef, now, location) {
  const scores = await locationRef.collection('verification')
    .orderBy('validDate', 'desc')
    .limit(SCORE_WINDOW_LIMIT)
    .get()
  const [completedThrough] = completedReferenceDates(location.timezone, now, 1)
  const profile = {
    ...aggregateSkill(scores.docs.map(document => document.data()).filter(score =>
      score.method === VERIFICATION_METHOD && score.validDate <= completedThrough &&
      (!location.dwdStationId || score.reference.stationId === location.dwdStationId) &&
      calendarLeadDays(score.capturedAt, score.validDate, location.timezone) === score.leadDays && score.leadDays > 0
    )),
    referenceSource: 'dwd-cdc',
    updatedAt: now.toISOString(),
    scoreWindowLimit: SCORE_WINDOW_LIMIT,
  }
  await locationRef.collection('calibration').doc('current').set({
    ...profile,
    storedAt: FieldValue.serverTimestamp(),
  })
  await locationRef.update(
    'latestOutlook.calibration', publicCalibration(profile),
    'calibrationUpdatedAt', FieldValue.serverTimestamp(),
  )
  return profile
}

export async function updateVerification(
  database,
  location,
  { now = new Date(), fetchImpl = fetch, backfillDays = 3, referenceLayer = null } = {},
) {
  const dates = completedReferenceDates(location.timezone, now, backfillDays)
  const references = await bestReferences(location, dates, referenceLayer, fetchImpl)
  const radolanStatus = await enrichReferencesWithRadolan(location, references, fetchImpl)
  const locationRef = database.collection('publicWeather').doc(location.id)
  await locationRef.set({ radolanStatus }, { merge: true })
  await commitSets(database, references.map((reference) => ({
    reference: locationRef.collection('references').doc(reference.date),
    data: { ...reference, storedAt: FieldValue.serverTimestamp() },
  })))
  const newScores = await scoreDueForecasts(database, location, references.map(measuredReference).filter(Boolean))
  if (!newScores) {
    const current = await locationRef.collection('calibration').doc('current').get()
    if (current.data()?.method === CALIBRATION_VERSION) return {
      referenceDays: references.length,
      newScores: 0,
      calibrationStatus: current.data().status,
      distinctDays: current.data().distinctDays,
      minimumDays: current.data().minimumDays,
      activeBuckets: current.data().activeBuckets,
      radolanStatus,
      aggregation: 'unchanged',
    }
  }
  const profile = await aggregateStoredScores(database, locationRef, now, location)
  return {
    referenceDays: references.length,
    newScores,
    calibrationStatus: profile.status,
    distinctDays: profile.distinctDays,
    minimumDays: profile.minimumDays,
    activeBuckets: profile.activeBuckets,
    radolanStatus,
  }
}
