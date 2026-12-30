import { existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { startServer } from './server'
import { serverOptions } from './options'

const production = process.argv.includes('--production')
if (!production && !existsSync('.env') && !process.env.RECOVERY_KEY) {
  writeFileSync('.env', 'RECOVERY_KEY=' + randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600 })
}
if (existsSync('.env')) process.loadEnvFile('.env')
const options = serverOptions(process.env, production)
mkdirSync('.data', { recursive: true, mode: 0o700 })
const backend = startServer(options)
await once(backend.server, 'listening')
console.log('NIGHT SLIDE listening on ' + options.host + ':' + options.port)
let closeWeb: (() => Promise<void>) | undefined
if (!production && (process.argv.includes('--dev') || process.argv.includes('--preview'))) {
  const vite = await import('vite')
  const config = { root: 'client', server: { strictPort: true }, preview: { strictPort: true } }
  const web = process.argv.includes('--dev') ? await (await vite.createServer(config)).listen() : await vite.preview(config)
  web.printUrls()
  closeWeb = () => web.close()
}
let stopping = false
for (const name of ['SIGINT','SIGTERM']) {
  process.once(name, () => {
    if (stopping) return
    stopping = true
    void Promise.all([backend.close(), closeWeb?.()]).then(() => process.exit(0), () => process.exit(1))
  })
}
