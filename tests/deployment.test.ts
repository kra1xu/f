import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { expect, it } from 'vitest'
import { parseReply, PROTOCOL_VERSION } from '@night-slide/shared'
import { serverOptions } from '../server/src/options'
import { startServer } from '../server/src/server'

const origin = 'https://localhost'
const env = { ORIGINS: origin, RECOVERY_KEY: randomBytes(32).toString('hex') }

it('requires explicit production settings and keeps the local stack on loopback', () => {
  for (const patch of [{ ORIGINS: '' }, { ORIGINS: origin + '/' }, { RECOVERY_KEY:'' }, { PORT:'0' }]) {
    expect(() => serverOptions({ ...env, ...patch }, true)).toThrow()
  }
  expect(serverOptions({ ...env, BIND:'0.0.0.0', TRUST_PROXY:'1' }, false))
    .toMatchObject({ host:'127.0.0.1', port:8787, trustProxy:false })
  expect(serverOptions({ ...env, PORT:'5000' }, true))
    .toMatchObject({ origins:[origin], site:'client/dist', port:5000, trustProxy:false })
})

it('serves a production build, health check and socket on one port and closes only once', async () => {
  const root = mkdtempSync(join(tmpdir(), 'night-site-'))
  mkdirSync(join(root, 'assets'))
  for (const f of ['index.html','privacy.html','sw.js','mark.svg','assets/main.js']) writeFileSync(join(root,f), f)
  const app = startServer({ ...serverOptions(env,true), port:0, site:root, db:':memory:' })
  try {
    await once(app.server,'listening')
    const addr = app.server.address()
    if (!addr || typeof addr === 'string') throw Error('Expected HTTP listener')
    const url = 'http://127.0.0.1:' + addr.port
    const page = await fetch(url)
    expect(await page.text()).toBe('index.html')
    expect(page.headers.get('Content-Security-Policy')).toContain('wss://localhost')
    expect(page.headers.get('Cache-Control')).toBe('no-cache')
    expect(await (await fetch(url + '/privacy.html?en')).text()).toBe('privacy.html')
    expect((await fetch(url + '/sw.js')).headers.get('Content-Type')).toContain('javascript')
    const script = await fetch(url + '/assets/main.js', { method:'HEAD' })
    expect(script.headers.get('Cache-Control')).toContain('immutable')
    expect(await script.text()).toBe('')
    expect(await (await fetch(url + '/healthz')).text()).toBe('ok\n')
    expect((await fetch(url + '/missing')).status).toBe(404)
    const socket = new WebSocket(url.replace('http:', 'ws:') + '/network', { origin })
    await once(socket,'open')
    const reply = once(socket, 'message')
    socket.send(JSON.stringify({ type:'hello', version:PROTOCOL_VERSION }))
    const [data] = await reply
    expect(parseReply(String(data))).toEqual({ type:'ready', version:PROTOCOL_VERSION })
    const closed = once(socket,'close')
    expect(app.close()).toBe(app.close())
    await closed
  } finally {
    await app.close()
    rmSync(root, { force:true, recursive:true })
  }
}, 20000)
