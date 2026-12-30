import { CONFIG } from './config'
import { courses, type NetError, type ServerMessage } from './network'

const reasons: Readonly<Record<NetError, true>> = Object.freeze({
  version:true, invalid:true, auth:true, taken:true, full:true, missing:true, joined:true,
  rate:true, motion:true, timeout:true, busy:true, offline:true, replaced:true, hostLeft:true, sleeping:true,
})
function record(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}
function bounded(x: unknown, min: number, max: number) {
  return typeof x === 'number' && x >= min && x <= max
}
function index(x: unknown, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && bounded(x, 0, max)
}
function id(x: unknown) {
  return typeof x === 'string' && /^(?:g[a-f0-9]{24}|a[0-9]{1,16})$/.test(x)
}
function nick(x: unknown) {
  return typeof x === 'string' && /^[a-zA-Z0-9_]{3,18}$/.test(x)
}
function room(x: unknown) {
  if (!record(x) || !courses.some(t => t === x.track) ||
      typeof x.name !== 'string' || !x.name.trim() || x.name.length > 48 || typeof x.id !== 'string') return false
  const permanent = x.kind === 'public'
  const capacity = permanent ? CONFIG.publicCapacity : CONFIG.playerCapacity
  return x.capacity === capacity && index(x.count, capacity) &&
    (permanent ? /^public-[0-2]$/.test(x.id) :
      (x.kind === 'private' || x.kind === 'player') && /^[a-f0-9]{16}$/.test(x.id))
}

function valid(x: unknown): x is ServerMessage {
  if (!record(x)) return false
  switch (x.type) {
    case 'deleted': case 'logout': case 'left': return true
    case 'ready': return index(x.version)
    case 'ping': return index(x.nonce)
    case 'error': return typeof x.reason === 'string' && Object.hasOwn(reasons, x.reason) &&
      (x.detail === undefined || typeof x.detail === 'string')
    case 'identity': return nick(x.nick) && typeof x.guest === 'boolean' &&
      (x.recovery === undefined || typeof x.recovery === 'string' && /^[a-f0-9]{40}$/.test(x.recovery))
    case 'rooms': return Array.isArray(x.rooms) && x.rooms.length <= 6 &&
      x.rooms.every(r => room(r) && r.kind !== 'private') && typeof x.more === 'boolean'
    case 'joined': return id(x.id) && room(x.room) && record(x.room) &&
      (x.room.kind === 'private' ? typeof x.code === 'string' && /^[A-Z0-9]{6}$/.test(x.code) : x.code === undefined)
    case 'rank': return Array.isArray(x.rows) && x.rows.length <= 20 &&
      x.rows.every(row => record(row) && nick(row.nick) && index(row.points))
    case 'remove': return id(x.id)
    case 'score': return index(x.banked) && bounded(x.pending, 0, Number.MAX_SAFE_INTEGER) &&
      index(x.multiplier, CONFIG.maxMultiplier) && x.multiplier !== 0 && bounded(x.graceLeft, 0, CONFIG.chainGrace)
    case 'car': {
      const c = x.car
      return record(c) && id(c.id) && nick(c.nick) && index(c.tick) && index(c.epoch) &&
        bounded(c.x, -5000, 5000) && bounded(c.y, -100, 500) && bounded(c.z, -5000, 5000) &&
        bounded(c.psi, -Math.PI, Math.PI) && bounded(c.speed, 0, CONFIG.maxNetworkSpeed) &&
        index(c.model, 2) && index(c.paint, 7)
    }
    default: return false
  }
}

/** Decode server replies before handing values to the UI, interpolation or the renderer. */
export function parseReply(text: string): ServerMessage | undefined {
  if (text.length > CONFIG.maxMessage) return
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const point = text.codePointAt(i)!
    bytes += point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4
    if (point > 65535) i++
    if (bytes > CONFIG.maxMessage) return
  }
  try {
    const message: unknown = JSON.parse(text)
    if (valid(message)) return message
  } catch {
    return undefined
  }
}
