import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMosmixKml } from '../src/mosmix.mjs'

const xml = `<?xml version="1.0" encoding="ISO-8859-1"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:dwd="https://opendata.dwd.de/weather/lib/pointforecast_dwd_extension_V1_0.xsd">
  <Document>
    <dwd:ExtendedData><dwd:ProductDefinition>
      <dwd:IssueTime>2026-08-09T00:00:00.000Z</dwd:IssueTime>
      <dwd:ReferencedModel><dwd:Model dwd:name="ICON" /></dwd:ReferencedModel>
      <dwd:ForecastTimeSteps>
        <dwd:TimeStep>2026-08-09T00:00:00.000Z</dwd:TimeStep>
        <dwd:TimeStep>2026-08-09T01:00:00.000Z</dwd:TimeStep>
      </dwd:ForecastTimeSteps>
    </dwd:ProductDefinition></dwd:ExtendedData>
    <Placemark><dwd:ExtendedData>
      <dwd:Forecast dwd:elementName="TTT"><dwd:value>293.15 295.15</dwd:value></dwd:Forecast>
      <dwd:Forecast dwd:elementName="RR1c"><dwd:value>0.5 1.5</dwd:value></dwd:Forecast>
    </dwd:ExtendedData></Placemark>
  </Document>
</kml>`

test('partial days cannot enter daily comparisons', () => {
  const result = parseMosmixKml(xml, { id: '10513' }, 'Europe/Berlin')
  assert.equal(result.daily[0].temperatureMean, null)
  assert.equal(result.daily[0].precipitationSum, null)
})

for (const [start, hours] of [['2026-03-28T23:00Z', 23], ['2026-08-08T22:00Z', 24], ['2026-10-24T22:00Z', 25]]) {
  test('MOSMIX local day with ' + hours + ' hours', () => {
    const times = Array.from({ length: hours + 1 }, (_, i) =>
      '<dwd:TimeStep>' + new Date(Date.parse(start) + i * 3600000).toISOString() + '</dwd:TimeStep>')
    const complete = xml.replace(/<dwd:TimeStep>[\s\S]*?<\/dwd:ForecastTimeSteps>/, times.join('') + '</dwd:ForecastTimeSteps>')
      .replace('293.15 295.15', '293.15 '.repeat(hours) + '300')
      .replace('0.5 1.5', '99 ' + '1 '.repeat(hours))
    const [day] = parseMosmixKml(complete, { id: '10513' }, 'Europe/Berlin').daily
    assert.equal(day.temperatureMean, 20)
    assert.equal(day.precipitationSum, hours)
    assert.equal(parseMosmixKml(complete.replace('99 1 ', '99 - '), {}, 'Europe/Berlin').daily[0].precipitationSum, null)
  })
}
