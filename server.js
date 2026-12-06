import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { normalize } from './public/usage.js'

const file = name => new URL(name, import.meta.url)
const source = 'data/service-usage.json'
const dataset = normalize(JSON.parse(readFileSync(file(source), 'utf8')))
const payload = JSON.stringify(dataset)
const routes = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/usage.js', ['usage.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/icons.svg', ['icons.svg', 'image/svg+xml']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
])

const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  } else if (path === '/api/usage') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(payload)
  } else if (routes.has(path)) {
    const [name, type] = routes.get(path)
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
    res.end(readFileSync(file('public/' + name)))
  } else {
    res.writeHead(404).end('Not found')
  }
})

const port = Number(process.env.PORT || 3000)
server.listen(port, '127.0.0.1', () => {
  console.log('Relay at http://127.0.0.1:' + server.address().port + ' using ' + source)
})
