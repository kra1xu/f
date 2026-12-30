import { readFileSync, readdirSync } from 'node:fs'
import { join, extname } from 'node:path'
import type { RequestListener } from 'node:http'

const types: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
})

/** Take a consistent snapshot of the small production bundle at startup. */
export function createSite(root: string, origins: readonly string[]): RequestListener {
  const files = new Map<string, { bytes: Buffer, type: string }>()
  function add(name: string) {
    const type = types[extname(name)]
    if (type) files.set('/' + name, { bytes: readFileSync(join(root, name)), type })
  }
  for (const name of ['index.html', 'privacy.html', 'mark.svg', 'sw.js']) add(name)
  for (const entry of readdirSync(join(root, 'assets'), { withFileTypes: true })) {
    if (entry.isFile()) add('assets/' + entry.name)
  }
  files.set('/', files.get('/index.html')!)
  files.set('/healthz', { bytes: Buffer.from('ok\n'), type: 'text/plain; charset=utf-8' })
  const sockets = origins.map(value => value.replace(/^http/, 'ws')).join(' ')
  const policy = [
    "default-src 'self'", "base-uri 'none'", "frame-ancestors 'none'", "object-src 'none'",
    "form-action 'none'", "connect-src 'self' " + sockets,
  ].join('; ')
  return (req, res) => {
    res.setHeader('Content-Security-Policy', policy)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    const path = req.url?.split('?', 1)[0] ?? ''
    const asset = files.get(path)
    if (!asset) {
      res.writeHead(404).end()
      return
    }
    if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    else if (path !== '/healthz') res.setHeader('Cache-Control', 'no-cache')
    res.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.bytes.length })
    res.end(req.method === 'HEAD' ? undefined : asset.bytes)
  }
}
