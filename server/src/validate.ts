import { CONFIG, courses, type ClientMessage } from '@night-slide/shared'

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
const number = (v: unknown, min: number, max: number) => typeof v === 'number' && v >= min && v <= max
const index = (v: unknown, max = 2147483647) => number(v, 0, max) && Number.isInteger(v)
const password = (v: unknown) => typeof v === 'string' && v.length >= 10 && v.length <= 128
const nick = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9_]{3,18}$/.test(v) && !/^guest_/i.test(v)

function valid(v: unknown): v is ClientMessage {
  if (!record(v)) return false
  const exact = (...keys: string[]) => Object.keys(v).length === keys.length + 1 &&
    keys.every(k => Object.hasOwn(v, k))
  const track = courses.some(name => name === v.track)
  switch (v.type) {
    case 'hello': return exact('version') && index(v.version)
    case 'guest': return exact('key') && typeof v.key === 'string' && /^[a-f0-9]{64}$/.test(v.key)
    case 'leave': case 'logout': case 'sleep': case 'restart': return exact()
    case 'pong': return exact('nonce') && index(v.nonce)
    case 'delete': return exact('password') && password(v.password)
    case 'login': case 'register': return exact('nick', 'password') && nick(v.nick) && password(v.password)
    case 'recover':
      return exact('nick', 'password', 'recovery') && nick(v.nick) && password(v.password) &&
        typeof v.recovery === 'string' && /^[a-f0-9]{40}$/.test(v.recovery)
    case 'list':
      return exact('track', 'kind', 'available', 'page') && (track || v.track === '') &&
        (v.kind === '' || v.kind === 'public' || v.kind === 'player') && typeof v.available === 'boolean' &&
        index(v.page, 100000)
    case 'rank':
      return exact('track', 'period') && (track || v.track === '') &&
        (v.period === 'weekly' || v.period === 'monthly' || v.period === 'all')
    case 'create':
      return exact('name', 'track', 'private') && track && typeof v.private === 'boolean' &&
        typeof v.name === 'string' && /^[\p{L}\p{N} _-]{1,24}$/u.test(v.name) && !!v.name.trim()
    case 'join':
      return exact('room') && typeof v.room === 'string' && /^(?:[A-Z0-9]{6}|public-[0-2]|[a-f0-9]{16})$/.test(v.room)
    case 'drive': {
      const p = v.pose
      return exact('seq','frames','pose','model','paint') && index(v.seq) && index(v.model, 2) &&
        index(v.paint, 7) && record(p) && Object.keys(p).length === 4 &&
        number(p.x,-5000,5000) && number(p.z,-5000,5000) && number(p.y,-100,500) &&
        number(p.speed,0,CONFIG.maxNetworkSpeed) && Array.isArray(v.frames) &&
        v.frames.length === Math.round(1 / CONFIG.FIXED_DT / CONFIG.sendHz) &&
        v.frames.every((f: unknown) => Array.isArray(f) && f.length === 6 && number(f[0],-1,1) &&
          number(f[1],0,1) && number(f[2],0,1) && typeof f[3] === 'boolean' && typeof f[4] === 'boolean' && typeof f[5] === 'boolean')
    }
    default: return false
  }
}

export function parsePacket(text: string): ClientMessage | undefined {
  try {
    const v: unknown = JSON.parse(text)
    if (valid(v)) return v
  } catch { return undefined }
  return undefined
}
