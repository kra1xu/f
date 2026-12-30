import type { ServerOptions } from './server'

const local = ['http://localhost:5173','http://localhost:4173','http://127.0.0.1:5173','http://127.0.0.1:4173']

function origin(value: string) {
  const text = value.trim()
  const url = new URL(text)
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if (text !== url.origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw Error('ORIGINS requires exact HTTPS origins or HTTP loopback origins without trailing slashes')
  }
  return text
}

export function serverOptions(env: NodeJS.ProcessEnv, production: boolean): ServerOptions {
  const origins = env.ORIGINS?.split(',').map(origin)
  if (production && !origins?.length) throw Error('Set ORIGINS for production')
  const host = production ? env.BIND ?? '127.0.0.1' : '127.0.0.1'
  if (host !== '127.0.0.1' && host !== '0.0.0.0') throw Error('Invalid BIND')
  const port = production ? Number(env.PORT ?? 8787) : 8787
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT')
  const key = env.RECOVERY_KEY ?? ''
  if (production && !/^[0-9a-f]{64}$/i.test(key)) throw Error('Set RECOVERY_KEY to 32 random bytes as 64 hex digits')
  return {
    port, host, db: '.data/night.sqlite', key, origins: origins ?? local,
    trustProxy: production && env.TRUST_PROXY === '1',
    ...(production ? { site: 'client/dist' } : {}),
  }
}
