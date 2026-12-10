const day = 86400000
export function offset(date, days) {
  return new Date(Date.parse(date) + days * day).toISOString().slice(0, 10)
}

export function dates(start, end) {
  const result = []
  for (let date = start; date <= end; date = offset(date, 1)) {
    result.push(date)
    if (date === end) break
  }
  return result
}

function number(value) {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) value = Number(value)
  return Number.isFinite(value) && value >= 0 ? value : null
}

function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date)
    && Number.isFinite(Date.parse(date)) && offset(date, 0) === date
}

export function normalize(input) {
  const raw = input
  if (!Array.isArray(raw)) throw Error('Expected a list of daily service records.')
  const kept = new Map()
  const audit = { input: raw.length, invalid: 0, duplicates: 0, conflicts: 0, missingCost: 0, excluded: [] }
  const names = new Map()
  for (const row of raw) {
    const name = typeof row?.service === 'string' ? row.service.trim() : ''
    const date = row?.date
    const requests = number(row?.requests)
    const errors = number(row?.errors)
    const latency = number(row?.p95_ms)
    const cost = number(row?.cost_usd)
    const region = typeof row?.region === 'string' ? row.region.trim() : ''
    if (!name || !validDate(date) || !Number.isSafeInteger(requests) ||
        !Number.isSafeInteger(errors) || errors > requests) {
      audit.invalid++
      continue
    }
    const id = name.toLowerCase()
    if (!names.has(id)) names.set(id, name)
    const record = { service: names.get(id), date, requests, errors, latency, cost, region }
    const key = date + '/' + id
    if (kept.has(key)) {
      if (JSON.stringify(kept.get(key)) === JSON.stringify(record)) audit.duplicates++
      else {
        audit.conflicts++
        audit.excluded.push({ ...record, service: name })
      }
      continue
    }
    kept.set(key, record)
  }
  const rows = [...kept.values()].sort((a,b) => a.date.localeCompare(b.date))
  if (!rows.length) throw Error('No usable records. Check the date, service, requests and errors fields.')
  if (Date.parse(rows.at(-1).date) - Date.parse(rows[0].date) > 3660 * day)
    throw Error('The date range is too wide. Check the input dates.')
  audit.missingCost = rows.filter(r => r.cost === null).length
  audit.missingLatency = rows.filter(r => r.latency === null).length
  audit.gaps = dates(rows[0].date, rows.at(-1).date).length * names.size - rows.length
  return { rows, audit }
}

export function summarize(rows) {
  let requests = 0, errors = 0, latency = null, cents = null
  for (const row of rows) {
    requests += row.requests
    errors += row.errors
    // A percentile cannot be averaged into a fleet percentile. Keep the worst observation.
    if (row.latency != null) latency = Math.max(latency ?? 0, row.latency)
    if (row.cost != null) cents = (cents ?? 0) + Math.round(row.cost * 100)
  }
  return {
    requests: rows.length ? requests : null,
    errors: rows.length ? errors : null,
    rate: requests ? 100 * errors / requests : null,
    latency, cost: cents === null ? null : cents / 100
  }
}

// A date can contribute to the average even if one service failed to report.
export function coverage(rows, days, services) {
  const counts = new Map()
  for (const { date } of rows) counts.set(date, (counts.get(date) ?? 0) + 1)
  let complete = 0, partial = 0
  for (const date of days) {
    if (counts.get(date) === services) complete++
    else if (counts.has(date)) partial++
  }
  return { complete, partial, reported: complete + partial, absent: days.length - complete - partial }
}

export function missingRecords(rows, days, services, limit = 5) {
  const seen = new Map()
  for (const { service, date } of rows) {
    if (!seen.has(service)) seen.set(service, new Set())
    seen.get(service).add(date)
  }
  const sample = []
  for (const service of services) {
    for (const date of days) {
      if (sample.length >= limit) return sample
      if (!seen.get(service)?.has(date)) sample.push({ service, date })
    }
  }
  return sample
}

export function series(rows, days) {
  const byDate = new Map(days.map(d => [d, []]))
  for (const row of rows) byDate.get(row.date)?.push(row)
  return days.map(date => ({ date, ...summarize(byDate.get(date)) }))
}

// Use the same two windows for every service, even when a service has gaps.
export function compare(rows, days) {
  const n = Math.min(7, Math.floor(days.length / 2))
  if (!n) return null
  const boundary = days.at(-n)
  const previous = rows.filter(r => r.date >= days.at(-2*n) && r.date < boundary)
  const current = rows.filter(r => r.date >= boundary)
  const before = summarize(previous), after = summarize(current)
  return { n, before, after, complete: previous.length === n && current.length === n }
}

export function serviceStats(rows, days) {
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.service)) groups.set(row.service, [])
    groups.get(row.service).push(row)
  }
  return [...groups].map(([service, records]) => {
    const comparison = compare(records, days)
    const { before, after, complete } = comparison ?? {}
    const change = complete && before.rate !== null && after.rate !== null
      ? after.rate - before.rate : null
    const impact = change === null ? null : Math.round(after.requests * change / 100)
    return { service, ...summarize(records), records, comparison, change, impact }
  }).sort((a,b) => (b.impact ?? 0) - (a.impact ?? 0) || b.errors - a.errors)
}
