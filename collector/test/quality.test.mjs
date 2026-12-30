import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDailyObservations, selectStation } from '../src/dwd-observations.mjs'
import { completedReferenceDates } from '../src/reference.mjs'
import { measuredReference } from '../src/firestore-verification.mjs'
import { scoreForecastRun } from '../src/verification.mjs'
import { aggregateSkill } from '../src/calibration.mjs'
import { buildSkillFusion } from '../src/skill-fusion.mjs'
import { buildShadowEvidence } from '../src/evidence-engine.mjs'

const date = '2026-03-30'
const timezone = 'Europe/Berlin'
const models = [{ id: 'm', includeInFusion: true, daily: [{ date, temperatureMembers: [10], precipitationMembers: [] }] }]
const reference = { date, temperatureMean: 10, precipitationSum: null, source: 'dwd-cdc' }

test('calendar gaps do not shorten the lead used for live or shadow weights', () => {
  const fusion = buildSkillFusion(models, null, '2026-03-26')
  assert.equal(fusion.daily[0].leadBucket, 'days-4-7')
  assert.equal(buildShadowEvidence(models, fusion, null).daily[0].leadBucket, 'days-4-7')
})

test('empty fields, invalid dates and wrong stations do not become measurements', () => {
  const rows = parseDailyObservations([
    'STATIONS_ID;MESS_DATUM;RSK;TMK',
    '2667;20260330; ;0',
    '2667;20260230;1;10',
    '2668;20260330;1;10',
    '2667;20260331;1;',
  ].join('\n'), 'provisional', '02667')
  assert.deepEqual(rows.map(row => [row.temperatureMean, row.precipitationSum]), [[0, null], [null, 1]])
  assert.throws(() => selectStation({ dwdStationId: '02667' }, [{ id: '00001' }]))
})

test('DST cannot skip yesterday or include today', () => {
  assert.deepEqual(completedReferenceDates(timezone, new Date('2026-03-29T22:15Z'), 2), ['2026-03-28', '2026-03-29'])
  assert.deepEqual(completedReferenceDates(timezone, new Date('2026-10-25T22:30Z'), 2), ['2026-10-23', '2026-10-24'])
})

test('only forecasts captured before local midnight qualify', () => {
  const score = capturedAt => scoreForecastRun({ capturedAt }, models, reference, timezone)
  assert.equal(score('2026-03-29T21:59Z').leadDays, 1)
  for (const time of ['2026-03-29T22:00Z', '2026-04-02T00:00Z', 'invalid', '2026-03-29T12:00']) {
    assert.equal(score(time), null)
  }
})

test('proxy rain and proxy temperatures are excluded from skill training', () => {
  assert.equal(measuredReference({ ...reference, source: 'proxy' }), null)
  assert.equal(measuredReference({ ...reference, precipitationSum: 7,
    variableSources: { temperature: 'dwd-cdc', precipitation: 'proxy' } }).precipitationSum, null)
})

test('missing rain survives live and shadow fusion without becoming dry weather', () => {
  const fusion = buildSkillFusion(models)
  for (const output of [fusion, buildShadowEvidence(models, fusion, null)]) {
    assert.equal(output.daily[0].precipitationP50, null)
    assert.equal(output.daily[0].rainProbability1mm, null)
  }
})

test('disjoint days cannot activate weights, missing Brier scores cannot activate rain', () => {
  const score = { temperatureAbsoluteError: 1, temperatureCRPS: 1, brier1mm: null, brier10mm: null }
  const doc = (validDate, modelScores) => ({ validDate, leadBucket: 'days-0-3', modelScores })
  const a = doc('2026-03-01', { a: score, b: score })
  const b = doc('2026-03-02', { a: score })
  const c = doc('2026-03-03', { b: score })
  assert.equal(aggregateSkill([a, a, b, c], { minimumDays: 2 }).status, 'collecting')
  const profile = aggregateSkill([a, doc(date, a.modelScores)], { minimumDays: 2 })
  assert.equal(profile.status, 'active')
  assert.equal(profile.metricsByBucket['days-0-3'].a.precipitationPairedDays, 0)
})

import { localRainTotals } from '../src/dwd-observations.mjs'

for (const [day, start, count] of [['2026-03-29', '2026-03-28T23:00Z', 138],
  ['2026-07-07', '2026-07-06T22:00Z', 144], ['2026-10-25', '2026-10-24T22:00Z', 150]]) {
  test('DWD interval ends for ' + day, () => {
    const rows = Array.from({ length: count + 1 }, (_, index) => {
      const stamp = new Date(Date.parse(start) + index * 600000).toISOString().replace(/\D/g, '').slice(0, 12)
      return '2667;' + stamp + ';' + (index === 0 ? 99 : index === count ? 2 : 0)
    })
    const parse = lines => localRainTotals('STATIONS_ID;MESS_DATUM;RWS_10\n' + lines.join('\n'), '02667', [day], timezone).get(day)
    const window = parse(rows)
    assert.equal(window.expected, count)
    assert.equal(window.sum, 2)
    assert.equal(parse(rows.slice(0, -1)).sum, null)
    assert.equal(parse([...rows, rows[1]]).sum, null)
    assert.equal(parse(rows.map((row, i) => i === 3 ? row.replace(/;0$/, ';-999') : row)).sum, null)
    assert.equal(measuredReference({ ...reference, precipitationSum: 2, rainWindow: window,
      variableSources: { precipitation: 'dwd-cdc-rws10' } }).precipitationSum, 2)
    assert.equal(measuredReference({ ...reference, precipitationSum: 2 }).precipitationSum, null)
  })
}

import { collectOpenMeteo, MODEL_DEFINITIONS } from '../src/openmeteo.mjs'
import { buildScenarioEngine } from '../src/forecast-analysis.mjs'

test('all throttled sources share one retry delay', async () => {
  const delays = []
  let calls = 0
  await assert.rejects(collectOpenMeteo({ latitude: 51, longitude: 7, timezone }, async () => {
    calls++
    return { ok: false, status: 429, headers: { get: () => '12' } }
  }, null, async delay => delays.push(delay)), /Zu wenige/)
  assert.deepEqual(delays, [13000])
  assert.equal(calls, MODEL_DEFINITIONS.length * 2)
})

test('incomplete rain trajectories do not create dry scenarios', () => {
  const daily = ['2026-03-30', '2026-03-31'].map(date => ({
    date, temperatureMembers: [5, 6, 7, 8], precipitationMembers: [],
  }))
  assert.deepEqual(buildScenarioEngine([{ id: 'm', daily }]).windows, [])
})
