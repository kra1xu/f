import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { WebSocket } from 'ws'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { CONFIG, PROTOCOL_VERSION } from '@night-slide/shared'
import type { CarPacket, ClientMessage, ServerMessage } from '@night-slide/shared'
import { startServer } from '../server/src/server'
import { parsePacket } from '../server/src/validate'
import { Accounts } from '../server/src/accounts'
import { RemoteBuffer } from '../client/src/net/interpolation'

const origin = 'http://localhost:5173'
let backend: ReturnType<typeof startServer>
let now = 0

beforeEach(async () => {
  now = 0
  backend = startServer({ port:0, db:':memory:', key:randomBytes(32).toString('hex'), origins:[origin], now:() => now })
  await once(backend.server, 'listening')
})
afterEach(async () => backend.close())

async function socket(handshake = true) {
  const addr = backend.server.address()
  if (!addr || typeof addr === 'string') throw Error('Missing port')
  const ws = new WebSocket('ws://127.0.0.1:' + addr.port + '/network', { origin })
  const messages: ServerMessage[] = []
  ws.on('message', data => messages.push(JSON.parse(data.toString()) as ServerMessage))
  await once(ws,'open')
  function send(m: ClientMessage) { ws.send(JSON.stringify(m)) }
  async function get<K extends ServerMessage['type']>(type: K) {
    for (let i = 0; i < 500; i++) {
      const index = messages.findIndex(m => m.type === type)
      if (index >= 0) return messages.splice(index,1)[0] as ServerMessage & { type: K }
      await new Promise(resolve => setTimeout(resolve,5))
    }
    throw Error('Missing packet ' + type + ' received ' + messages.map(m => m.type))
  }
  if (handshake) {
    send({ type:'hello', version:PROTOCOL_VERSION })
    expect((await get('ready')).version).toBe(PROTOCOL_VERSION)
  }
  return { ws, send, get }
}

async function guest(key = randomBytes(32).toString('hex')) {
  const client = await socket()
  client.send({ type:'guest', key })
  await client.get('identity')
  return client
}
const join = { type:'join', room:'public-0' } as const
const list = { type:'list', track:'', kind:'', available:false, page:0 } as const
const drive: Extract<ClientMessage,{type:'drive'}> = {
  type:'drive', seq:0, frames:Array.from({ length:6 }, () => [0,1,0,false,false,true]),
  pose:{ x:-42, y:0, z:30, speed:0 }, model:0, paint:1,
}
it('relays server simulation, rejects double join and removes the car on a position jump', async () => {
  const a = await guest(), b = await guest()
  a.send(join)
  const { id } = await a.get('joined')
  b.send(join)
  expect((await b.get('joined')).room.count).toBe(2)
  a.send(join)
  expect((await a.get('error')).reason).toBe('joined')
  a.send(drive)
  const { car } = await b.get('car')
  expect(car.id).toBe(id)
  expect(car.speed).toBeGreaterThan(0)
  expect(car.z).toBeLessThan(30)
  expect((await a.get('score')).banked).toBe(0)
  a.send({ ...drive, seq:1, pose:{ ...drive.pose, x:400 } })
  expect((await a.get('error')).reason).toBe('motion')
  expect((await b.get('remove')).id).toBe(id)
})

it('keeps codes unlisted, filters rooms and closes a private room on host disconnect', async () => {
  const a = await guest(), b = await guest()
  a.send({ type:'create', track:'Pine Lot', private:true, name:'Snow' })
  const room = await a.get('joined')
  expect(room.code).toMatch(/^[A-Z0-9]{6}$/)
  b.send({ ...list, track:'Pine Lot' })
  expect((await b.get('rooms')).rooms.map(r => r.id)).toEqual(['public-2'])
  b.send({ type:'join', room:room.room.id })
  expect((await b.get('error')).reason).toBe('missing')
  b.send({ type:'join', room:room.code! })
  await b.get('joined')
  a.ws.terminate()
  expect((await b.get('error')).reason).toBe('hostLeft')
  b.send({ type:'join', room:room.code! })
  expect((await b.get('error')).reason).toBe('missing')
})

it('enforces eight including the host and clears a sleeping player', async () => {
  const host = await guest()
  host.send({ type:'create', name:'Club', track:'Falcon Pass', private:false })
  const { room } = await host.get('joined')
  const members = await Promise.all(Array.from({ length:8 }, () => guest()))
  const request = { type:'join', room:room.id } as const
  for (const c of members.slice(0,7)) {
    c.send(request)
    await c.get('joined')
  }
  const last = members[7]!
  last.send(request)
  expect((await last.get('error')).reason).toBe('full')
  last.send({ ...list, available:true, kind:'player' })
  expect((await last.get('rooms')).rooms).toEqual([])
  members[0]!.send({ type:'sleep' })
  expect((await members[0]!.get('error')).reason).toBe('sleeping')
  last.send(request)
  expect((await last.get('joined')).room.count).toBe(8)
  host.send({ type:'leave' })
  expect((await last.get('error')).reason).toBe('hostLeft')
})

it('replaces an overlapping guest connection once and leaves public rooms permanent', async () => {
  const key = randomBytes(32).toString('hex')
  const a = await guest(key), b = await guest()
  a.send(join)
  const { id } = await a.get('joined')
  b.send(join)
  await b.get('joined')
  const next = await guest(key)
  expect((await a.get('error')).reason).toBe('replaced')
  expect((await b.get('remove')).id).toBe(id)
  next.send(join)
  expect(await next.get('joined')).toMatchObject({ id, room:{ count:2, capacity:30 } })
  next.ws.terminate()
  await b.get('remove')
  b.send({ type:'leave' })
  await b.get('left')
  b.send(list)
  expect((await b.get('rooms')).rooms.map(r => r.count)).toEqual([0,0,0])
})

it('expires a silent host after 15 seconds while responsive peers stay connected', async () => {
  const a = await guest(), b = await guest()
  a.send({ type:'create', name:'Club', track:'Harbor Yard', private:false })
  b.send({ type:'join', room:(await a.get('joined')).room.id })
  await b.get('joined')
  for (let i = 1; i <= 3; i++) {
    now = CONFIG.heartbeatMs * i
    backend.pulse()
    b.send({ type:'pong', nonce:(await b.get('ping')).nonce })
    b.send(list)
    await b.get('rooms')
  }
  expect((await b.get('error')).reason).toBe('hostLeft')
})

it('rejects incompatible versions and malformed, oversized or excessive messages', async () => {
  const a = await socket(false)
  a.send({ type:'hello', version:99 })
  expect((await a.get('error')).detail).toContain('Expected version 1')
  const b = await socket()
  b.ws.send('{"type":"guest"}')
  expect((await b.get('error')).reason).toBe('invalid')
  const c = await socket()
  const closed = once(c.ws,'close')
  c.ws.send('x'.repeat(2049))
  expect((await closed)[0]).toBe(1009)
  const d = await socket()
  for (let i = 0; i < 40; i++) d.send(list)
  expect((await d.get('error')).reason).toBe('rate')
  expect(parsePacket(JSON.stringify({ ...drive, points:1000 }))).toBeUndefined()
  expect(parsePacket(JSON.stringify({ ...drive, pose:{ ...drive.pose, speed:71 } }))).toBeUndefined()
})
it('rotates a single-use recovery code, revokes prior sessions and deletes an account', async () => {
  const a = await socket(), b = await socket()
  const nick = 'Slide_1', password = randomBytes(16).toString('hex')
  a.send({ type:'register', nick, password })
  const recovery = (await a.get('identity')).recovery!
  const reset = { type:'recover', nick, recovery, password:randomBytes(16).toString('hex') } as const
  b.send(reset)
  expect((await b.get('identity')).recovery).not.toBe(recovery)
  expect((await a.get('error')).reason).toBe('replaced')
  const c = await socket()
  c.send(reset)
  expect((await c.get('error')).reason).toBe('auth')
  c.send({ type:'login', nick, password:reset.password })
  expect((await c.get('identity')).guest).toBe(false)
  c.send({ type:'delete', password })
  expect((await c.get('error')).reason).toBe('auth')
  c.send({ type:'delete', password:reset.password })
  await c.get('deleted')
  c.send({ type:'login', nick, password:reset.password })
  expect((await c.get('error')).reason).toBe('auth')
},20000)

it('aggregates UTC calendar windows per track and cascades account deletion', async () => {
  const db = new Accounts(':memory:',randomBytes(32).toString('hex'))
  const password = randomBytes(16).toString('hex')
  try {
    const a = (await db.register('Pilot', password))!
    const date = Date.UTC(2026,11,30)
    db.bank(a.id, 'Pine Lot', 11, date)
    db.bank(a.id, 'Harbor Yard', 20, date - 10 * 86400000)
    db.bank(a.id, 'Pine Lot', 30, Date.UTC(2026,10,1))
    expect(db.rank('weekly','',date)[0]?.points).toBe(11)
    expect(db.rank('monthly','',date)[0]?.points).toBe(31)
    expect(db.rank('all','Pine Lot',date)[0]?.points).toBe(41)
    await db.delete(a.id, a.nick, password)
    expect(db.rank('all','',date)).toEqual([])
  } finally { db.close() }
},10000)

it('delays samples by 100 ms, wraps heading, clamps extrapolation and snaps on reset', () => {
  const b = new RemoteBuffer()
  const car: CarPacket = { ...drive.pose, x:0, id:'1', nick:'Test', model:1, paint:1, tick:1, epoch:1, psi:3 }
  b.push(car,0)
  b.push({ ...car, tick:2, x:1, psi:-3 },50)
  expect(b.sample(125)[0]!.x).toBe(.5)
  expect(b.sample(125)[0]!.psi).toBeCloseTo(Math.PI)
  expect(b.sample(800)[0]!.x).toBe(6)
  b.push({ ...car, epoch:2, x:50 },810)
  expect(b.sample(820)[0]!.x).toBe(50)
})

it('banks an input-driven drift once, including after reconnecting to view the leaderboard', async () => {
  const { createTracks } = await import('../client/src/world/tracks')
  const { TrackWorld } = await import('../client/src/world/TrackWorld')
  const { TrackRun } = await import('../client/src/world/TrackRun')
  const { createVehicleState, stepVehicle } = await import('../client/src/sim/vehicle')
  const { DEFAULT_TUNING } = await import('../client/src/sim/tuning')
  const a = await socket()
  const password = randomBytes(16).toString('hex')
  a.send({ type:'register', nick:'TrackTest', password })
  await a.get('identity')
  a.send(join)
  await a.get('joined')
  const world = new TrackWorld(createTracks()[0]!)
  const run = new TrackRun(world)
  const car = createVehicleState()
  run.respawn(car)
  let banked = 0
  for (let seq = 0; seq < 140; seq++) {
    now += 50
    const frames: typeof drive.frames = []
    for (let i = 0; i < 6; i++) {
      const steer = seq < 56 ? 0 : seq < 62 ? .65 : seq < 84 ? -.22 : 0
      const throttle = seq < 56 ? 1 : seq < 84 ? .4 : 0
      const brake = seq < 84 ? 0 : 1
      const handbrake = seq >= 56 && seq < 62
      const input = { steer, throttle, brake, handbrake, reset:false, pause:false }
      frames.push([steer, throttle, brake, handbrake, false, true])
      const before = { ...car }
      stepVehicle(car, input, world, DEFAULT_TUNING, CONFIG.FIXED_DT)
      run.update(before, car, input, CONFIG.FIXED_DT)
    }
    const { x, y, z } = car
    a.send({ ...drive, seq, frames, pose:{ x,y,z,speed:Math.hypot(car.vx,car.vy) } })
    banked = (await a.get('score')).banked
  }
  expect(banked).toBeGreaterThan(0)
  a.ws.terminate()
  const b = await socket()
  b.send({ type:'rank', period:'weekly', track:'Harbor Yard' })
  expect((await b.get('rank')).rows).toEqual([{nick:'TrackTest',points:banked}])
  b.send({ type:'rank', period:'monthly', track:'Pine Lot' })
  expect((await b.get('rank')).rows).toEqual([])
},20000)
