import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { coverage, missingRecords, normalize, summarize, serviceStats, dates, series } from './public/usage.js'

const record = { service: 'api', date: '2026-10-01', requests: 100, errors: 1, p95_ms: 120, cost_usd: 1.1 }

test('case and whitespace cannot turn a duplicate into another service', () => {
  const copy = { ...record, service: ' API ' }
  const { rows, audit } = normalize([record, copy, { ...copy, requests: 122 }])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].requests, 100)
  assert.equal(audit.duplicates, 1)
  assert.equal(audit.excluded[0].requests, 122)
})

test('bad dates and impossible counters are rejected, zero traffic is valid', () => {
  const { rows, audit } = normalize([
    { ...record, date: '2026-02-30' }, { ...record, errors: 101 },
    { ...record, requests: -1 }, { ...record, errors: null },
    { ...record, requests: 0, errors: 0 }
  ])
  assert.equal(audit.invalid, 4)
  assert.equal(summarize(rows).rate, null)
  assert.equal(summarize(rows).requests, 0)
})

test('rates use all requests, missing measurements do not erase traffic', () => {
  const { rows } = normalize([record, {
    ...record, service: 'other', requests: 900, errors: 0, p95_ms: null, cost_usd: -7
  }])
  assert.deepEqual(summarize(rows), { requests: 1000, errors: 1, rate: 0.1, latency: 120, cost: 1.1 })
  assert.equal(summarize(rows.slice(1)).cost, null)
})

test('a gap is not a zero and prevents a misleading comparison', () => {
  const days = dates('2026-10-01','2026-10-04')
  const { rows } = normalize([record, { ...record, date: days[3] }])
  assert.equal(series(rows, days)[1].requests, null)
  assert.equal(serviceStats(rows,days)[0].impact, null)
  assert.equal(serviceStats([rows[0]],days.slice(0,1))[0].change, null)
})

test('the expected number of failures scales with recent traffic', () => {
  const days = dates('2026-10-01','2026-10-02')
  const { rows } = normalize([record, { ...record, date: days[1], requests: 400, errors: 12 }])
  const result = serviceStats(rows, days)[0]
  assert.equal(result.change, 2)
  assert.equal(result.impact, 8)
})

test('October source reconciles to the reviewed totals and top service', () => {
  const input = JSON.parse(readFileSync(new URL('./data/service-usage.json', import.meta.url)))
  const { rows, audit } = normalize(input)
  assert.equal(rows.length, 239)
  assert.deepEqual([audit.duplicates,audit.conflicts,audit.gaps,audit.missingLatency,audit.missingCost], [1,1,1,2,1])
  const total = summarize(rows)
  assert.deepEqual([total.requests,total.errors,total.cost,total.latency], [44229319,167518,16713.25,1389])
  const [top] = serviceStats(rows, dates('2026-10-01','2026-10-30'))
  assert.equal(top.service,'search')
  assert.equal(top.impact,29009)
})

test('partial days count once, absent days do not, and zero traffic is reported', () => {
  const days = dates('2026-10-01','2026-10-03')
  const {rows} = normalize([record, {...record, service:'search'},
    {...record, date:days[1], requests:0, errors:0}])
  assert.deepEqual(coverage(rows, days, 2), { complete:1, partial:1, reported:2, absent:1 })
  assert.deepEqual(missingRecords(rows, days, ['api','search'], 2), [
    {service:'api',date:days[2]}, {service:'search',date:days[1]}
  ])
})

test('October has 29 full days and one partial date', () => {
  const { rows } = normalize(JSON.parse(readFileSync(new URL('./data/service-usage.json', import.meta.url))))
  const days = dates(rows[0].date, rows.at(-1).date)
  const services = new Set(rows.map(row => row.service))
  assert.deepEqual(coverage(rows, days, services.size), {complete:29,partial:1,reported:30,absent:0})
  assert.deepEqual(missingRecords(rows, days, services), [{ service:'web-gateway', date:'2026-10-19' }])
})

test('the last four-digit calendar year ends without rolling into an extended ISO date', () => {
  assert.deepEqual(dates('9999-12-30', '9999-12-31'), ['9999-12-30', '9999-12-31'])
})
