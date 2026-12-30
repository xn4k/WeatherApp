import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { decodeRadolan, enrichReferencesWithRadolan } from '../src/radolan.mjs'

function gridFixture() {
  const header = Buffer.from('SF010000100000000BY0000000VS 3PR E-01 GP 900x900\x03', 'latin1')
  const data = Buffer.alloc(900 * 900 * 2)
  for (let index = 0; index < 900 * 900; index += 1) data.writeUInt16LE(10, index * 2)
  return Buffer.concat([header, data])
}

test('RADOLAN SF binary values become a local 3x3 grid mean', () => {
  const result = decodeRadolan(gridFixture(), 50.9991, 7.0387)
  assert.equal(result.precipitationSum, 1)
  assert.equal(result.pixelCount, 9)
  assert.equal(result.header.precision, 0.1)
})

test('RADOLAN never replaces a station measurement, zero or gap', async () => {
  const location = { latitude: 50.9991, longitude: 7.0387, timezone: 'Europe/Berlin' }
  const grid = gzipSync(gridFixture())
  const index = [26, 27, 28].map(day => `raa01-sf_10000-2612${day}2250-dwd---bin.gz`).join(' ')
  const references = [1.7, 0, null].map((precipitationSum, i) => ({
    date: `2026-12-${26 + i}`,
    precipitationSum,
    variableSources: { precipitation: precipitationSum === null ? null : 'dwd-cdc-rws10' },
  }))
  const before = structuredClone(references)
  const result = await enrichReferencesWithRadolan(location, references,
    async url => new Response(url.endsWith('.gz') ? grid : index))
  assert.equal(result.references, 3)
  for (const [i, { radolan, ...station }] of references.entries()) {
    assert.deepEqual(station, before[i])
    assert.equal(radolan.precipitationSum, 1)
  }
})
