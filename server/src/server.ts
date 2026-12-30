import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { createSite } from './site'
import { createHash } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { CONFIG, PROTOCOL_VERSION, type ClientMessage, type NetError, type ServerMessage } from '@night-slide/shared'
import { Accounts } from './accounts'
import { Rooms, type Driver } from './rooms'
import { parsePacket } from './validate'

export interface ServerOptions {
  port: number
  host?: string
  trustProxy?: boolean
  site?: string
  db: string
  key: string
  origins: readonly string[]
  now?: () => number
}

export function startServer(options: ServerOptions) {
  const now = options.now ?? (() => performance.now())
  const http = createServer(options.site ? createSite(options.site, options.origins)
    : (_req, res) => { res.writeHead(426).end() })
  const db = new Accounts(options.db, options.key)
  const rooms = new Rooms()
  const sessions = new Map<string, () => void>()
  const timers = new Set<() => void>()
  const attempts = new Map<string, number[]>()
  const jobs = new Set<Promise<void>>()
  const server: WebSocketServer = new WebSocketServer({
    server: http, path: '/network', perMessageDeflate: false,
    maxPayload: CONFIG.maxMessage,
    verifyClient: (info: { origin: string }) => server.clients.size < 256 && options.origins.includes(info.origin),
  })
  const pulse = () => {
    for (const tick of timers) tick()
    for (const [ip, hits] of attempts) if (now() - hits[hits.length - 1]! > 60000) attempts.delete(ip)
  }
  const clock = setInterval(pulse, 500)
  server.on('connection', (ws, req) => {
    const chain = req.headers['x-forwarded-for']
    const address = options.trustProxy && typeof chain === 'string' ? chain.split(',').at(-1)?.trim() : undefined
    const ip = address && isIP(address) ? address : req.socket.remoteAddress ?? ''
    let dead = false, ready = false, busy = false
    let last = now(), ping = last, nonce = 0, ack = 0
    const timestamps: number[] = []
    function send(message: ServerMessage) {
      if (dead || ws.readyState !== WebSocket.OPEN) return
      const text = JSON.stringify(message)
      if (Buffer.byteLength(text) > CONFIG.maxMessage || ws.bufferedAmount > 262144) {
        release()
        ws.terminate()
        return
      }
      ws.send(text)
    }
    const p: Driver = { id: '', nick: '', account: undefined, send, room: undefined, drive: undefined }
    function signOut() {
      rooms.leave(p)
      if (p.id && sessions.get(p.id) === replace) sessions.delete(p.id)
      p.id = p.nick = ''
      p.account = undefined
    }
    function release() {
      if (dead) return
      dead = true
      timers.delete(tick)
      signOut()
    }
    function fail(reason: NetError, detail: string = reason) {
      send({ type: 'error', reason, detail })
      release()
      ws.close(1008, detail)
    }
    const replace = () => fail('replaced')
    function identify(id: string, nick: string, account?: number, recovery?: string) {
      if (dead) return
      sessions.get(id)?.()
      sessions.set(id, replace)
      p.id = id
      p.nick = nick
      p.account = account
      send({ type: 'identity', nick, guest: !account, ...(recovery ? { recovery } : {}) })
    }
    function tick() {
      const t = now()
      if (t - last >= CONFIG.timeoutMs) {
        fail('timeout')
        ws.terminate()
      } else if (ready && t - ping >= CONFIG.heartbeatMs) {
        ping = t
        send({ type: 'ping', nonce: ++nonce })
      }
    }
    timers.add(tick)
    ws.on('close', release)
    ws.on('error', release)

    async function authenticate(m: Extract<ClientMessage, { password: string }>) {
      if (m.type === 'delete') {
        if (!p.account || !await db.delete(p.account, p.nick, m.password)) return send({ type: 'error', reason: 'auth' })
        signOut()
        return send({ type: 'deleted' })
      }
      const result = m.type === 'register' ? await db.register(m.nick, m.password)
        : m.type === 'recover' ? await db.recover(m.nick, m.password, m.recovery)
        : await db.login(m.nick, m.password)
      if (!result) return send({ type: 'error', reason: m.type === 'register' ? 'taken' : 'auth' })
      const recovery = 'recovery' in result && typeof result.recovery === 'string' ? result.recovery : undefined
      if (dead && m.type === 'recover') sessions.get('a' + result.id)?.()
      identify('a' + result.id, result.nick, result.id, recovery)
    }

    function handle(m: ClientMessage) {
      if (m.type === 'hello') {
        if (m.version !== PROTOCOL_VERSION) return fail('version', 'Protocol mismatch. Expected version ' + PROTOCOL_VERSION)
        if (ready) return fail('invalid')
        ready = true
        return send({ type: 'ready', version: PROTOCOL_VERSION })
      }
      if (!ready) return fail('version', 'Send hello with protocol version ' + PROTOCOL_VERSION)
      if (m.type === 'pong') {
        if (m.nonce <= ack || m.nonce > nonce) return fail('invalid')
        ack = m.nonce
        last = now()
        return
      }
      if (m.type === 'sleep') {
        rooms.leave(p)
        return send({ type: 'error', reason: 'sleeping' })
      }
      if (busy) return send({ type: 'error', reason: 'busy' })
      if (m.type === 'rank') return send({ type: 'rank', rows: db.rank(m.period, m.track) })
      if (m.type === 'list') return rooms.list(p, m)
      if (m.type === 'guest') {
        if (p.id) return send({ type: 'error', reason: 'auth' })
        const id = createHash('sha256').update(m.key).digest('hex').slice(0, 24)
        return identify('g' + id, 'Guest_' + id.slice(0, 8))
      }
      if ('password' in m) {
        if (m.type !== 'delete' && p.id) return send({ type: 'error', reason: 'auth' })
        const hits = (attempts.get(ip) ?? []).filter(t => now() - t < 60000)
        if (hits.length >= 24 || jobs.size >= 4) return send({ type: 'error', reason: 'busy' })
        hits.push(now())
        attempts.set(ip, hits)
        busy = true
        const work = authenticate(m).catch(() => fail('busy')).finally(() => {
          jobs.delete(work)
          busy = false
        })
        jobs.add(work)
        return
      }
      if (!p.id) return send({ type: 'error', reason: 'auth' })
      switch (m.type) {
        case 'logout': signOut(); return send({ type: 'logout' })
        case 'create': return rooms.create(p, m.name, m.track, m.private, now())
        case 'join': return rooms.join(p, m.room, now())
        case 'leave': rooms.leave(p); return send({ type: 'left' })
        case 'restart': return rooms.restart(p, now())
        case 'drive': return rooms.drive(p, m, now(), db)
      }
    }
    ws.on('message', (data, binary) => {
      if (dead) return
      const t = now()
      while (timestamps.length && t - timestamps[0]! >= 1000) timestamps.shift()
      if (timestamps.length >= CONFIG.messageRate) return fail('rate')
      timestamps.push(t)
      const message = binary ? undefined : parsePacket(data.toString())
      if (!message) return fail('invalid')
      try { handle(message) } catch { fail('busy') }
    })
  })

  http.listen(options.port, options.host ?? '127.0.0.1')
  let closing: Promise<void> | undefined
  async function shutdown() {
    clearInterval(clock)
    const closed = new Promise<void>(resolve => http.close(() => resolve()))
    http.closeAllConnections()
    for (const client of server.clients) client.terminate()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await closed
    await Promise.all(jobs)
    db.close()
  }
  return {
    server, pulse,
    close() { return closing ??= shutdown() },
  }
}
