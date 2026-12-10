import { coverage, missingRecords, normalize, dates, offset, summarize, series, serviceStats } from './usage.js'

const motion = matchMedia('(prefers-reduced-motion: no-preference)')
let previousLine, firstDraw = true
const $ = id => document.getElementById(id)
const icon = name => `<svg aria-hidden="true" class="icon"><use href="/icons.svg#${name}"/></svg>`
for (const node of document.querySelectorAll('[data-i]')) node.outerHTML = icon(node.dataset.i)
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt = n => n == null ? '—' : Math.round(n).toLocaleString('en-US')
const usd = n => n == null ? '—' : n.toLocaleString('en-US',{style:'currency',currency:'USD'})
const percent = n => n == null ? '—' : n.toFixed(2) + '%'
const dateLabel = (d, year = false) => new Date(d).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: year ? 'numeric' : undefined, timeZone: 'UTC'
})
const measures = {
  requests: { title: 'Total requests', short: 'Requests', icon: 'Flow', color: '#166454', format: fmt },
  rate: { title: 'Error rate', short: 'Error rate', icon: 'Fault', color: '#bf4524', format: percent },
  latency: { title: 'Highest daily p95', short: 'P95 latency', icon: 'Speed', color: '#79601e', format: n => n == null ? '—' : fmt(n) + ' ms' }
}
let data, first, last, start, end, filtered, days, daily, stats
let metric = 'rate', sort = 'impact', direction = -1

function load(dataset) {
  data = dataset
  first = start = data.rows[0].date
  last = end = data.rows.at(-1).date
  const names = [...new Set(data.rows.map(r => r.service))].sort()
  $('service').replaceChildren(new Option('All services', ''), ...names.map(s => new Option(s,s)))
  for (const id of ['start','end']) {
    $(id).min = first
    $(id).max = last
  }
  $('search').value = ''
  $('dashboard').hidden = false
  render()
}

function render() {
  const service = $('service').value
  filtered = data.rows.filter(r => (!service || r.service === service) && r.date >= start && r.date <= end)
  days = dates(start, end)
  daily = series(filtered, days)
  stats = serviceStats(filtered, days)
  $('rangeText').textContent = start === end ? dateLabel(end,true) :
    dateLabel(start, start.slice(0,4) !== end.slice(0,4)) + ' – ' + dateLabel(end,true)
  const expected = service ? 1 : $('service').options.length - 1
  const gaps = expected * days.length - filtered.length
  $('scope').innerHTML =
    `${expected} service${expected === 1 ? '' : 's'} <b>·</b> ${days.length} day${days.length === 1 ? '' : 's'} <b>·</b> ${filtered.length}/${expected*days.length} records · ${gaps ? `<button id="gapNotice">${gaps} missing service record${gaps===1?'':'s'}</button>` : 'Complete coverage'}`
  if ($('gapNotice')) $('gapNotice').onclick = showQuality
  $('status').classList.remove('loading')
  $('status').hidden = !!filtered.length
  $('status').textContent = 'No records for these filters. Try a different date range or service.'
  $('export').disabled = !filtered.length
  $('foot').textContent = fmt(filtered.length) + ' daily records · ' + usd(summarize(filtered).cost) + ' recorded cost' + (filtered.some(r => r.cost===null) ? ' · * Incomplete cost data' : '')
  $('updated').textContent = 'Last updated ' + dateLabel(last,true)
  renderMetrics()
  renderChart()
  if (firstDraw && motion.matches) {
    const totals=summarize(filtered)
    for(const node of document.querySelectorAll('.metric strong')){
      const key=node.parentElement.dataset.key, startTime=performance.now()
      function tick(t){
        const f=Math.min(1,Math.max(0,(t-startTime)/550))
        node.textContent=measures[key].format(totals[key]*(1-(1-f)**3))
        if(f<1)requestAnimationFrame(tick)
      }
      if(totals[key]!=null)requestAnimationFrame(tick)
    }
  }
  firstDraw=false
  renderAlerts()
  renderTable()
}

function linePath(values, x, y, baseline) {
  let line = '', fill = '', begin
  values.forEach((v,i) => {
    if (v === null) return
    if (i === 0 || values[i-1] === null) begin = x(i)
    const point = x(i) + ',' + y(v)
    line += (begin === x(i) ? 'M' : 'L') + point
    fill += (begin === x(i) ? 'M'+begin+','+baseline+'L' : 'L') + point
    if (values[i+1] == null) fill += 'L'+x(i)+','+baseline+'Z'
  })
  return { line, fill }
}

function plot(values, width, height, key, min, max, small = false) {
  const x = i => values.length === 1 ? width/2 : i * width/(values.length-1)
  const y = v => height - (v-min)/(max-min || 1)*height
  const { line, fill } = linePath(values,x,y,height)
  const dots = values.map((v,i) => v !== null && (values[i-1] == null && values[i+1] == null ||
    (!small && i === values.length-1)) ? `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="currentColor" stroke="white" stroke-width="1.5"/>` : '').join('')
  return `<defs><linearGradient id="${key}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".19"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
    <path class="wash" d="${fill}" fill="url(#${key})"/><path class="trace" pathLength="1" d="${line}" fill="none" stroke="currentColor" stroke-width="${small?1.8:2.6}" stroke-linejoin="round" stroke-linecap="round"/>${dots}`
}

function axisRange(key,min,max) {
  const compact = v => key==='requests' ? Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:2}).format(v) : measures[key].format(v)
  return compact(min)+' – '+compact(max)
}
function renderMetrics() {
  const totals = summarize(filtered)
  const expected = $('service').value ? 1 : $('service').options.length - 1
  const { reported, partial } = coverage(filtered, days, expected)
  const average = reported ? fmt(totals.requests / reported) + ' avg. over ' + reported +
    (reported === 1 ? ' day' : ' days') + (partial ? ' (' + partial + ' partial)' : '') : 'No data'
  const peak = filtered.find(r => r.latency === totals.latency && r.latency !== null)
  $('metrics').innerHTML = Object.entries(measures).map(([key,m]) => {
    const values = daily.map(d => d[key]), valid = values.filter(v => v !== null)
    const min = Math.min(...valid), max = Math.max(...valid)
    const caption = {
      requests: average,
      rate: fmt(totals.errors) + ' failed requests',
      latency: peak ? esc(peak.service) + ' · ' + dateLabel(peak.date) : 'No measurements'
    }[key]
    return `<button class="panel metric" data-key="${key}" aria-pressed="${metric===key}" style="--accent:${m.color}">
      <span class="label">${icon(m.icon)}${m.title}</span><strong>${m.format(totals[key])}</strong>
      <svg class="spark" viewBox="0 0 112 58" aria-hidden="true">${valid.length ? plot(values,112,38,'spark'+key,min-(max-min)*.1,max,true):''}<text y="54" x="56" text-anchor="middle">${valid.length ? axisRange(key,min,max) : ''}</text></svg>
      <span class="caption">${caption}</span></button>`
  }).join('')
}

function renderChart() {
  const graph = $('graph'), m = measures[metric]
  $('chartTitle').textContent = ($('service').value ? $('service').value+' · ' : '') + (metric === 'requests' ? 'Request volume' : metric === 'rate' ? 'Daily error rate' : 'Highest daily p95')
  $('tabs').innerHTML = Object.entries(measures).map(([k,v]) =>
    `<button data-key="${k}" aria-pressed="${k===metric}">${v.short}</button>`).join('')
  const values = daily.map(d=>d[metric]), valid = values.filter(v=>v!==null)
  graph.onpointermove = graph.onfocus = graph.onkeydown = graph.onblur = graph.onpointerleave = null
  $('tabs').style.setProperty('--index', Object.keys(measures).indexOf(metric))
  if (!valid.length) { graph.innerHTML = '<p class="empty">No measurements for these dates.</p>'; return }
  const w = graph.clientWidth - 94, h = graph.clientHeight - 44
  const peak = Math.max(...valid) || 1
  const power = 10**Math.floor(Math.log10(peak/4))
  const step = Math.ceil(peak*1.16/4/power*2)/2*power
  const max = step*4
  const axis = n => (n >= 1000 ? Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(n) : +n.toPrecision(4)) + (metric==='rate'?'%':metric==='latency'?' ms':'')
  const grid = Array.from({length:5},(_,i)=>`<path d="M0 ${h*i/4}h${w}" stroke="#dfe4ec" stroke-dasharray="3 4"/><text x="-10" y="${h*i/4+4}" text-anchor="end">${axis((4-i)*step)}</text>`).join('')
  const ticks = Math.max(2,Math.min(days.length,Math.floor(w/80)+1))
  const positions = new Set(Array.from({length:ticks},(_,i)=>Math.round(i*(days.length-1)/(ticks-1))))
  const x = i => days.length===1 ? w/2 : i*w/(days.length-1)
  const labels = [...positions].map(i=>`<text x="${x(i)}" y="${h+25}" text-anchor="middle">${dateLabel(days[i])}</text>`).join('')
  const mean = summarize(filtered)[metric]
  const weekends = days.map((day,i)=>{
    if(days.length < 7 || ![0,6].includes(new Date(day).getUTCDay())) return ''
    const half = w/(days.length-1)/2
    const left = Math.max(0,x(i)-half)
    return `<rect x="${left}" width="${Math.min(w,x(i)+half)-left}" height="${h}" fill="#edf0e9"/>`
  }).join('')
  const baseline = metric==='rate' && mean!==null ? `<path d="M0 ${h*(1-mean/max)}h${w}" stroke="#435865" stroke-dasharray="6 4"/>` : ''
  graph.innerHTML = `<svg width="100%" height="100%" aria-hidden="true" style="color:${m.color}"><g transform="translate(58,13)">${weekends}${grid}${baseline}${labels}${plot(values,w,h,'area',0,max)}
    <g id="cursor" visibility="hidden"><path d="M0 0v${h}" stroke="#8490aa" stroke-dasharray="4 3"/><circle r="5" fill="currentColor" stroke="white" stroke-width="2"/></g></g></svg>
    <div id="tooltip" role="status" hidden></div>`
  const trace = graph.querySelector('.trace')
  const next = trace.getAttribute('d')
  if (motion.matches && previousLine && previousLine!==next && previousLine.replace(/[0-9.]+/g,'')===next.replace(/[0-9.]+/g,'')) {
    trace.style.animation='none'
    trace.animate([{d:'path("'+previousLine+'")'},{d:'path("'+next+'")'}],{duration:420,easing:'ease-out'})
  }
  previousLine=next
  graph.insertAdjacentHTML('beforeend',`<small class="legend">${baseline?'– – Period error rate '+percent(mean):metric==='requests'?'Daily request totals':'Daily maximum in milliseconds'}${weekends?' · Shaded weekends':''}</small>`)
  let index = days.length-1
  function inspect(i) {
    index = Math.min(days.length-1,Math.max(0,i))
    const v = values[index], pos = x(index)
    $('cursor').setAttribute('visibility','visible')
    $('cursor').setAttribute('transform','translate('+pos+' 0)')
    const dot = $('cursor').querySelector('circle')
    dot.setAttribute('cy',h*(1-v/max))
    dot.setAttribute('visibility',v===null?'hidden':'visible')
    const tip = $('tooltip')
    tip.hidden = false
    const d = daily[index]
    tip.innerHTML = dateLabel(d.date,true)+'<strong>'+m.format(v)+'</strong>'+ (d.requests===null?'No record':fmt(d.errors)+' failures / '+fmt(d.requests)+' requests')
    tip.style.left = Math.max(0, Math.min(w+94-tip.offsetWidth,pos+(pos>w/2?44-tip.offsetWidth:68)))+'px'
  }
  graph.onpointermove = e => inspect(Math.round((e.clientX-graph.getBoundingClientRect().left-58)/w*(days.length-1)))
  graph.onfocus = () => inspect(index)
  graph.onkeydown = e => {
    if (['ArrowRight','ArrowLeft'].includes(e.key)) {
      e.preventDefault()
      inspect(index+(e.key==='ArrowRight'?1:-1))
    }
    if (e.key==='Escape') graph.blur()
  }
  graph.onblur = graph.onpointerleave = () => {
    $('cursor').setAttribute('visibility','hidden')
    $('tooltip').hidden = true
  }
}

function renderAlerts() {
  const alerts = stats.filter(s=>s.change>=.25 && s.impact>0)
  const n = Math.min(7,Math.floor(days.length/2))
  const windows = n ? dateLabel(days.at(-n))+'–'+dateLabel(end)+' vs '+dateLabel(days.at(-2*n))+'–'+dateLabel(days.at(-n-1)) : 'Select two or more dates'
  $('period').textContent = 'Totals and error rates for '+$('rangeText').textContent+'. Costs in USD.'
  $('definition').textContent = n
    ? 'Extra failures = recorded failures minus the number expected at the earlier rate, using the later traffic volume ('+windows+'). A dash means a comparison is unavailable.'
    : 'Select two or more dates to compare failures.'
  const omissions = filtered.filter(r=>r.cost===null).map(r=>r.service+' on '+dateLabel(r.date))
  $('costnote').textContent = omissions.length ? '* Cost excludes missing or negative charges for '+omissions.join(', ')+'.' : ''
  const text = !stats.length ? 'No records in this range.' : !n ? 'Select at least two days to compare error rates.' :
    !stats.some(s=>s.change!==null) ? 'Too few complete days to compare error rates.' : 'No comparable service rose by 0.25 percentage points or more.'
  const top = alerts[0]
  $('review').textContent = top ? top.service.charAt(0).toUpperCase()+top.service.slice(1)+' failed more often after '+dateLabel(days.at(-n-1)) : 'Error rate comparison'
  $('alerts').innerHTML = top ? alerts.slice(0,2).map(s=>{
    const {before,after}=s.comparison
    return `<button class="alert" data-detail="${esc(s.service)}">
      ${alerts.length>1?'<b>'+esc(s.service)+'</b>':''}
      <span class="ratePair" aria-label="Error rates by period"><span>${dateLabel(days.at(-2*n))}–${dateLabel(days.at(-n-1))}<strong>${percent(before.rate)}</strong></span>
      <span>${dateLabel(days.at(-n))}–${dateLabel(end)}<strong>${percent(after.rate)}</strong></span></span>
      <span>${fmt(after.errors)} requests failed. That’s about <b>${fmt(s.impact)} more</b> than expected at the previous rate.</span>
      ${alerts.length===1 && before.latency!==null && after.latency!==null ? `<span>Peak p95 went from ${measures.latency.format(before.latency)} to ${measures.latency.format(after.latency)}.</span>` : ''}
      <span class="link">Daily records ${icon('ArrowRight')}</span></button>`
  }).join('') : `<div class="empty">${text}</div>`
  if(top) $('alerts').insertAdjacentHTML('beforeend',`<button id="isolate" class="plain">${$('service').value?'Show all services':'Show only '+esc(top.service)} ${icon('Filter')}</button>`)
  if($('isolate')) $('isolate').onclick=()=>{
    $('service').value=$('service').value?'':top.service
    metric='rate'
    $('service').onchange()
  }

}

const columns = {service:'Service', requests:'Requests',errors:'Failures',rate:'Error rate',latency:'Peak p95',cost:'Cost',impact:'Extra failures'}
function renderTable() {
  const q = $('search').value.trim().toLowerCase()
  const list = stats.filter(s=>s.service.toLowerCase().includes(q))
  list.sort((a,b) => {
    if (a[sort] === null || b[sort] === null) return Number(a[sort]===null)-Number(b[sort]===null)
    return direction * (sort==='service'?a.service.localeCompare(b.service):a[sort]-b[sort])
  })
  $('count').textContent = list.length
  $('services').dataset.sorted = columns[sort] + (direction===1?' (ascending)':' (descending)')
  $('columns').innerHTML = Object.entries(columns).map(([k,v])=>`<th aria-sort="${k===sort?(direction===1?'ascending':'descending'):'none'}"><button data-sort="${k}">${v}${icon('ArrowUpDown')}</button></th>`).join('')+'<th aria-label="Details"></th>'
  $('rows').innerHTML = list.map((s,i)=>{
    return `<tr style="--row:${i}" data-detail="${esc(s.service)}"><td><button class="plain name">${esc(s.service)}</button></td><td>${fmt(s.requests)}</td><td>${fmt(s.errors)}</td><td>${percent(s.rate)}</td><td>${measures.latency.format(s.latency)}</td><td>${usd(s.cost)}${s.records.some(r=>r.cost===null)?'<sup title="Missing or negative costs excluded">*</sup>':''}</td>
      <td><span class="${s.impact>0?'bad':s.impact<0?'good':''}">${s.impact>0?'+':''}${fmt(s.impact)}</span></td><td>${icon('ChevronRight')}</td></tr>`
  }).join('')
  for(const row of $('rows').rows){
    Object.values(columns).forEach((label,i)=>row.cells[i].dataset.label=label)
  }
  $('none').hidden = !!list.length
  $('none').textContent = q ? 'No matching services. Try a shorter name.' : 'No records in this range.'
}

function ask(title, message, action) {
  const box = $('confirmBox')
  $('confirmTitle').textContent = title
  $('confirmMessage').textContent = message
  $('confirmAction').textContent = action
  box.returnValue = 'cancel'
  return new Promise(resolve => {
    box.addEventListener('close', () => resolve(box.returnValue === 'ok'), {once:true})
    box.showModal()
  })
}

function modal(title, html) {
  $('modalTitle').textContent = title
  $('content').innerHTML = html
  document.querySelector('dialog').showModal()
}
function showQuality() {
  const a = data.audit
  const services = Array.from($('service').options, option => option.value).filter(Boolean)
  const missing = missingRecords(data.rows, dates(first, last), services)
    .map(({ service, date }) => esc(service) + ' on ' + dateLabel(date, true))
  modal('Data quality',`<p>All dates and services in the loaded file.</p>
    <dl>${Object.entries({'Source rows':a.input,'Daily records kept':data.rows.length,'Exact repeats skipped':a.duplicates,'Conflicting repeats skipped':a.conflicts,'Invalid rows skipped':a.invalid,'Records without latency':a.missingLatency,'Missing or negative costs':a.missingCost,'Missing service days':a.gaps}).map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${missing.length ? `<p><b>Missing records</b><br>${missing.join(', ')}${a.gaps>missing.length?'…':''}</p>` : ''}
    <p>Each service gets one record per day. The first valid entry wins. Missing days stay blank. Peak p95 is the highest reported daily p95. Missing latency and negative costs are omitted only from their respective metrics.</p>
    ${a.excluded.map(r=>`<p><b>${esc(r.service)} · ${dateLabel(r.date)}</b><br>The second record conflicts with an earlier entry. Its ${fmt(r.requests)} requests are excluded pending confirmation.</p>`).join('')}
    <label class="upload">Open a local JSON file<input id="file" type="file" accept=".json,application/json"></label><p id="error" role="alert"></p>
    <small>The file stays in this tab. Reload to restore the server data.</small>`)
  $('file').onchange = async e => {
    const file = e.target.files[0]
    if (!file) return
    try {
      const dataset = normalize(JSON.parse(await file.text()))
      if (!await ask('Load this report?', file.name+' will replace the current view until you reload.', 'Load report')) return
      load(dataset)
      notify('File loaded')
      document.querySelector('dialog').close()
    } catch (err) { $('error').textContent = err.message }
  }
}
function detail(name) {
  const s = stats.find(item=>item.service===name)
  const c = s.comparison
  modal(name,`<p>${$('rangeText').textContent} · ${s.records.length} of ${days.length} days reported</p>
    ${s.change===null?'<p>Two complete periods with traffic are needed to compare rates.</p>':
    `<p>From ${dateLabel(days.at(-2*c.n))} to ${dateLabel(days.at(-c.n-1))}, ${percent(c.before.rate)} of requests failed. From ${dateLabel(days.at(-c.n))} to ${dateLabel(end)}, <b>${fmt(c.after.errors)} of ${fmt(c.after.requests)}</b> failed (${percent(c.after.rate)}).</p>
    <p>At the earlier rate, we’d expect about ${fmt(c.after.requests*c.before.rate/100)} failures in the later period.</p>`}
    <button id="focusService" class="primary">View service trend ${icon('ArrowRight')}</button>
    <table><thead><tr><th>Date</th><th>Requests</th><th>Failures</th><th>Peak p95</th></tr></thead><tbody>
    ${series(s.records,days).reverse().map(r=>`<tr><td>${dateLabel(r.date)}</td><td>${fmt(r.requests)}</td><td>${fmt(r.errors)}</td><td>${measures.latency.format(r.latency)}</td></tr>`).join('')}</tbody></table>`)
  $('focusService').onclick = () => {
    $('service').value = name
    $('search').value = ''
    metric = 'rate'
    document.querySelector('dialog').close()
    render()
    moveToSection($('overview'))
  }
}
$('quality').onclick = showQuality
$('explain').onclick = () => modal('How ranking works',`<p>We compare the last seven days with the seven before them. Shorter ranges use two equal windows, dropping the earliest day if needed.</p>
<p>We multiply the change in error rate by recent request volume to estimate extra failures. A negative number means fewer failures than expected.</p>
<p>The two largest increases appear here if their error rates rose by at least 0.25 percentage points and the estimate rounds to one or more failures. A dash means a period has missing days or no traffic.</p>`)
$('close').onclick = () => document.querySelector('dialog').close()
$('service').onchange = () => { $('search').value=''; render() }
$('search').oninput = renderTable
$('reset').onclick = () => { metric='rate'; sort='impact'; direction=-1; load(data); moveToSection($('overview')) }
function calendar(open) {
  $('calendar').hidden = !open
  $('range').setAttribute('aria-expanded',open)
  $('start').value = start
  $('end').value = end
  $('end').min = start
}
$('start').oninput = () => { $('end').min = $('start').value }
$('range').onclick = () => calendar($('calendar').hidden)
$('cancel').onclick = () => calendar(false)
$('calendar').onsubmit = e => {
  e.preventDefault()
  start = $('start').value
  end = $('end').value
  calendar(false)
  render()
}
document.onkeydown = e => { if (e.key==='Escape' && !$('calendar').hidden) { calendar(false); $('range').focus() } }
document.onclick = e => {
  if (!e.target.closest('.date-wrap') && !$('calendar').hidden) calendar(false)
  const preset = e.target.closest('.presets button')
  if (preset) {
    const n = Number(preset.value)
    start = n && offset(last,1-n)>first ? offset(last,1-n) : first
    end = last
    calendar(false)
    render()
  }
  const action = e.target.closest('[data-key],[data-sort],[data-detail]')
  if (!action) return
  const d = action.dataset
  if (d.key) {
    metric = d.key
    const parent = action.parentElement
    renderMetrics()
    renderChart()
    parent.querySelector('[data-key="'+metric+'"]').focus({preventScroll:true})
  }
  if (d.sort) {
    direction = sort===d.sort ? -direction : d.sort==='service'?1:-1
    sort = d.sort
    renderTable()
    $('columns').querySelector('[data-sort="'+sort+'"]').focus({preventScroll:true})
  }
  if (d.detail) detail(d.detail)
}
$('export').onclick = () => {
  const lines = filtered.map(r=> {
    const safe = /^[=+@-]/.test(r.service) ? "'"+r.service : r.service
    const region = /^[=+@-]/.test(r.region) ? "'"+r.region : r.region
    return [r.date,'"'+safe.replaceAll('"','""')+'"','"'+region.replaceAll('"','""')+'"',r.requests,r.errors,r.latency,r.cost].join(',')
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([['date,service,region,requests,errors,p95_ms,cost_usd',...lines].join('\r\n')],{type:'text/csv'}))
  link.download = 'usage-'+start+'-'+end+'.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
$('printReport').onclick = () => window.print()
document.addEventListener('keydown', event => {
  if(event.key==='Escape' && $('links').classList.contains('open')) $('menu').click()
})
document.addEventListener('click', event => {
  if(!event.target.closest('header') && $('links').classList.contains('open')) $('menu').click()
})
document.addEventListener('keydown', e=>{
  if(e.ctrlKey || e.altKey || e.metaKey || e.repeat || !data || document.querySelector('dialog[open]') ||
     e.target.closest('input,textarea,select,[contenteditable]')) return
  if(e.key==='/'){e.preventDefault();$('find').click()}
  if(['1','2','3'].includes(e.key)){
    e.preventDefault()
    $('tabs').children[Number(e.key)-1].click()
    $('graph').focus()
  }
})
let toastTimer
function notify(message){
  $('toast').textContent=message
  $('toast').hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('toast').hidden=true,2800)
}
function summary(){
  const t=summarize(filtered)
  return [$('service').value||'All services',$('rangeText').textContent,fmt(t.requests)+' requests',percent(t.rate)+' error rate',$('scope').innerText,$('review').textContent,...Array.from(document.querySelectorAll('#alerts .alert, #alerts .empty'),el=>el.innerText.replace('Daily records','').trim())].join('\n')
}
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(summary());notify('Summary copied')}
  catch{modal('Copy summary','<textarea readonly>'+esc(summary())+'</textarea>')}
}
$('contact').onclick=()=>{
  modal('Email this report','<p>Review the summary in your email app before sending.</p><form id="email"><label>Recipient<input type="email" required id="recipient"></label><button class="primary">Open draft</button></form>')
  $('email').onsubmit=e=>{
    e.preventDefault()
    location.href='mailto:'+encodeURIComponent($('recipient').value)+'?subject=Service%20overview&body='+encodeURIComponent(summary())
    $('close').click()
  }
}
$('menu').onclick=()=> $('menu').setAttribute('aria-expanded',$('links').classList.toggle('open'))
$('links').onclick=()=>{if($('links').classList.contains('open'))$('menu').click()}
$('topBtn').onclick=()=>moveToSection($('overview'))

// Keep the page, progress indicator and active section on the same frame.
const pageHeader = document.querySelector('header')
const sectionLinks = [...document.querySelectorAll('#links a')]
let pendingScroll = false
function scrollState(){
  pendingScroll = false
  const limit = document.documentElement.scrollHeight - innerHeight
  const progress = limit > 0 ? Math.max(0, Math.min(1, scrollY / limit)) : 0
  const boundary = pageHeader.offsetHeight + Math.min(135, innerHeight * .18)
  let active = 'overview'
  if (!$('dashboard').hidden) {
    if ($('services').getBoundingClientRect().top <= boundary) active = 'services'
    if ($('faq').getBoundingClientRect().top <= boundary || progress >= .999) active = 'faq'
  }
  for (const link of sectionLinks) {
    const current = link.hash === '#' + active
    if (current === link.classList.contains('active')) continue
    link.classList.toggle('active', current)
    if (current) link.setAttribute('aria-current','location')
    else link.removeAttribute('aria-current')
  }
  pageHeader.classList.toggle('scrolled',scrollY > 4)
  $('progress').style.transform='scaleX('+progress+')'
  $('topBtn').hidden=scrollY<230
}
function scheduleScrollState(){
  if (pendingScroll) return
  pendingScroll = true
  requestAnimationFrame(scrollState)
}
addEventListener('scroll',scheduleScrollState,{passive:true})
addEventListener('resize',scheduleScrollState)
new ResizeObserver(scheduleScrollState).observe(document.body)
scrollState()

// A critically damped spring keeps successive wheel ticks continuous without overshoot.
let wheelFrame = 0, targetY = 0, positionY = 0, lastFrame = 0, velocity = 0
let sectionFrame = 0
function stopMotion(){
  cancelAnimationFrame(wheelFrame)
  cancelAnimationFrame(sectionFrame)
  wheelFrame = 0
  sectionFrame = 0
  velocity = 0
}
function glide(now){
  const dt = Math.min(64, Math.max(0, now - lastFrame))
  lastFrame = now
  const tau = 68
  const decay = Math.exp(-dt / tau)
  const gap = positionY - targetY
  const impulse = velocity + gap / tau
  positionY = targetY + (gap + impulse * dt) * decay
  velocity = (velocity - impulse * dt / tau) * decay
  const done = Math.abs(targetY - positionY) < .55
  window.scrollTo({top:done ? targetY : positionY, behavior:'instant'})
  wheelFrame = done ? 0 : requestAnimationFrame(glide)
}
function wheelStep(event){
  if(sectionFrame) stopMotion()
  const delta = event.deltaY
  const discrete = event.deltaMode === 1 || (Number.isInteger(delta) && Math.abs(delta) >= 80 && delta % 10 === 0)
  if (!discrete || !motion.matches || !event.cancelable || event.defaultPrevented ||
      event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.deltaX ||
      document.querySelector('dialog[open]') || event.target.closest('select,input,textarea,dialog,#calendar,.table-wrap[tabindex]')) {
    stopMotion()
    return
  }
  const limit = Math.max(0,document.documentElement.scrollHeight - innerHeight)
  if (!wheelFrame || Math.sign(targetY-positionY) !== Math.sign(delta)) {
    positionY = targetY = scrollY
    velocity = 0
  }
  const step = event.deltaMode === 1 ? delta * 18 : delta
  targetY = Math.max(0, Math.min(limit,targetY + step))
  if (!wheelFrame && targetY === scrollY) return
  event.preventDefault()
  if (!wheelFrame) {
    lastFrame = performance.now()
    wheelFrame = requestAnimationFrame(glide)
  }
}
function moveToSection(section){
  stopMotion()
  const start = scrollY
  const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0
  const limit = Math.max(0,document.documentElement.scrollHeight - innerHeight)
  const destination = Math.max(0,Math.min(limit,start + section.getBoundingClientRect().top - inset))
  const distance = destination - start
  if(!motion.matches || Math.abs(distance)<4){
    window.scrollTo({top:destination,behavior:'instant'})
    return
  }
  const duration = Math.min(780, 340 + Math.sqrt(Math.abs(distance)) * 12)
  const began = performance.now()
  function advance(now){
    const t = Math.max(0,Math.min(1,(now-began)/duration))
    const eased = t*t*t*(10+t*(6*t-15))
    window.scrollTo({top:start+distance*eased,behavior:'instant'})
    sectionFrame = t<1 ? requestAnimationFrame(advance) : 0
  }
  sectionFrame = requestAnimationFrame(advance)
}
for(const link of [...sectionLinks,document.querySelector('.brand')]){
  link.addEventListener('click',event=>{
    if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const section = document.getElementById(link.hash.slice(1))
    if(!section || !section.getClientRects().length) return
    event.preventDefault()
    if(location.hash!==link.hash) history.pushState(null,'',link.hash)
    section.tabIndex=-1
    section.focus({preventScroll:true})
    moveToSection(section)
  })
}
addEventListener('wheel',wheelStep,{passive:false})
for (const name of ['pointerdown','keydown','touchstart','hashchange','popstate','pagehide','resize']) {
  addEventListener(name,stopMotion,{capture:true,passive:true})
}
motion.addEventListener('change',stopMotion)
$('find').onclick=()=>{
  modal('Search dashboard','<input id="query" type="search" aria-label="Search dashboard" placeholder="Service, section or question"><div id="matches"></div>')
  const items=[['Overview',()=>moveToSection($('overview'))],['Service breakdown',()=>moveToSection($('services'))],['Data quality',showQuality],...Array.from(document.querySelectorAll('details'),el=>[el.querySelector('summary').textContent,()=>{el.open=true;moveToSection(el)}]),...Array.from($('service').options).slice(1).map(o=>[o.value,()=>{$('service').value=o.value;$('service').onchange();moveToSection($('overview'))}])]
  $('query').oninput=()=>{
    $('matches').replaceChildren()
    for(const [label,action] of items){
      if(!label.toLowerCase().includes($('query').value.trim().toLowerCase()))continue
      const b=document.createElement('button')
      b.textContent=label
      b.onclick=()=>{$('close').click();action()}
      $('matches').append(b)
    }
    if(!$('matches').children.length)$('matches').textContent='No matches. Try a service name.'
  }
  $('query').oninput()
  $('query').focus()
}
function preferences(allow){
  if(location.protocol!=='file:')document.cookie='relayConsent='+(allow?'yes':'no')+'; SameSite=Strict; Max-Age=2592000; Path=/'
  $('cookies').hidden=true
  try{
    if(!allow) sessionStorage.removeItem('campaign')
    if(allow){
      const tags=[...new URLSearchParams(location.search)].filter(([k])=>/^utm_(source|medium|campaign|term|content)$/.test(k))
      if(tags.length)sessionStorage.setItem('campaign',JSON.stringify(Object.fromEntries(tags)))
    }
  }catch{notify('Browser storage unavailable')}
}
$('privacy').onclick=()=>{$('cookies').hidden=false}
$('yes').onclick=()=>preferences(true)
$('no').onclick=()=>preferences(false)
if(location.protocol==='file:') $('cookies').hidden=false
else {
  const decision=document.cookie.match(/(?:^|; )relayConsent=(yes|no)/)
  if(decision)preferences(decision[1]==='yes')
  else $('cookies').hidden=false
}

// A single local handoff note. Only ciphertext and a random salt and IV are stored.
$('note').onclick=()=>{
  let saved
  try{saved=JSON.parse(localStorage.getItem('relayNote'))}catch{notify('Local storage unavailable');return}
  modal('Private handoff note','<p>Stored encrypted in this browser only. A lost password cannot be recovered.</p><form id="locker"><label>Password (12+ characters)<input type="password" id="pwd" required minlength="12" autocomplete="off"></label><button type="button" id="reveal">Show password</button><textarea id="memo" aria-label="Note" placeholder="What should the next shift check?" required></textarea><button class="primary" id="saveNote">Save note</button><p id="feedback" role="status"></p></form>')
  const pwd=$('pwd'), memo=$('memo')
  $('locker').addEventListener('invalid',e=>{
    $('feedback').textContent=e.target===pwd?'Enter at least 12 characters.':'Write a note before saving.'
    $('feedback').setAttribute('role','alert')
  },true)
  if(saved){memo.hidden=true;memo.disabled=true;$('saveNote').textContent='Unlock'}
  $('reveal').onclick=()=>{
    pwd.type=pwd.type==='password'?'text':'password'
    $('reveal').textContent=pwd.type==='password'?'Show password':'Hide password'
  }
  $('locker').onsubmit=async e=>{
    e.preventDefault()
    const unlock=memo.disabled, encoder=new TextEncoder()
    try{
      const salt=unlock?new Uint8Array(saved.salt):crypto.getRandomValues(new Uint8Array(16))
      const iv=unlock?new Uint8Array(saved.iv):crypto.getRandomValues(new Uint8Array(12))
      const base=await crypto.subtle.importKey('raw',encoder.encode(pwd.value),'PBKDF2',false,['deriveKey'])
      const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
      const options={name:'AES-GCM',iv}
      if(unlock){
        memo.value=new TextDecoder().decode(await crypto.subtle.decrypt(options,key,new Uint8Array(saved.bytes)))
        memo.disabled=memo.hidden=false
        $('saveNote').textContent='Save changes'
        $('feedback').textContent='Note unlocked'
      }else{
        if(saved&&!await ask('Replace your note?', 'The previous version cannot be restored.', 'Save changes'))return
        const bytes=new Uint8Array(await crypto.subtle.encrypt(options,key,encoder.encode(memo.value)))
        localStorage.setItem('relayNote',JSON.stringify({salt:[...salt],iv:[...iv],bytes:[...bytes]}))
        $('close').click()
        notify('Encrypted note saved')
      }
    }catch{if($('feedback'))$('feedback').textContent=unlock?'Unable to unlock. Check the password.':'Could not save. Check browser storage.'}
  }
}
document.querySelector('dialog').addEventListener('close',()=>{if(!document.querySelector('dialog').open)$('content').replaceChildren()})


try {
  document.getElementById('status').classList.add('loading')
  const response = await fetch('/api/usage')
  if (!response.ok) throw Error('Could not load service data.')
  load(await response.json())
  new ResizeObserver(renderChart).observe($('graph'))
} catch (err) {
  $('status').classList.remove('loading')
  $('status').textContent = err.message+' '
  const retry=document.createElement('button')
  retry.textContent='Try again'
  retry.onclick=()=>location.reload()
  $('status').append(retry)
  $('copy').disabled=$('find').disabled=true
  $('quality').disabled = $('export').disabled = $('range').disabled = true
}
