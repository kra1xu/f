import { expect, it, vi } from 'vitest'
import { Mesh } from 'three'
import { CONFIG, EventBus } from '@night-slide/shared'
import { StateMachine } from '../client/src/core/StateMachine'
import { GameSession } from '../client/src/game/GameSession'
import { GhostRecorder, GHOST_MAX_TICKS, GHOST_STEP, GHOST_STRIDE, sampleGhost } from '../client/src/game/Ghost'
import { GHOST_MAX_BYTES, GHOST_VERSION, decodeGhost, encodeGhost, ghostKey } from '../client/src/game/ghostCodec'
import { SAVE_KEY, SaveStore } from '../client/src/game/SaveStore'
import { GhostCar } from '../client/src/render/GhostCar'
import { createVehicleState } from '../client/src/sim/vehicle'
import { createTracks } from '../client/src/world/tracks'
import { TrackRun } from '../client/src/world/TrackRun'
import { TrackWorld } from '../client/src/world/TrackWorld'

const tracks = createTracks().map(t => new TrackWorld(t))
const world = tracks[0]!
const track = world.data.name
const pose = () => ({ x:0, y:0, z:0, psi:0, pitch:0, roll:0, steer:0, spin:0 })

function memory() {
  const values = new Map<string,string>()
  return {
    getItem: (key:string) => values.get(key) ?? null,
    setItem: (key:string, value:string) => { values.set(key, value) },
    removeItem: (key:string) => { values.delete(key) },
  }
}
function record(ticks: number, course = world) {
  const recorder = new GhostRecorder(course, 2)
  const car = Object.assign(createVehicleState(), course.data.spawn)
  car.vx = 14
  for (let i = 1; i <= ticks; i++) {
    car.x = course.data.spawn.x + i / 10
    car.psi = i <= 6 ? 3.13 : -3.13
    car.steerAngle = i <= 6 ? .25 : -.25
    recorder.fixedUpdate(car)
  }
  return recorder.finish(car)!
}

it('records 20 Hz on integer ticks, keeps the start and appends the exact partial finish', () => {
  const run = record(14)
  expect(GHOST_STEP * CONFIG.FIXED_DT).toBe(.05)
  expect(run.samples.length).toBe(4 * GHOST_STRIDE)
  expect(record(120).samples.length).toBe(21 * GHOST_STRIDE)
  expect(encodeGhost(record(14))).toEqual(encodeGhost(run))
  expect(sampleGhost(run,0,pose()).x).toBe(world.data.spawn.x)
  expect(sampleGhost(run,13,pose()).x).toBeCloseTo(world.data.spawn.x + 1.3)
  expect(sampleGhost(run,99,pose()).x).toBeCloseTo(world.data.spawn.x + 1.4)
  expect(sampleGhost(record(1),.5,pose()).x).toBeCloseTo(world.data.spawn.x + .05)
})

it('interpolates fractional ticks on the short arc and always writes the same output object', () => {
  const run = record(12)
  const out = pose()
  expect(sampleGhost(run, 9, out)).toBe(out)
  expect(out.psi).toBeCloseTo(Math.PI, 5)
  expect(out.steer).toBeCloseTo(0)
  expect(out.x).toBeCloseTo(world.data.spawn.x + .9)
  expect(sampleGhost(run, 9.5, out)).toBe(out)
  expect(out.x).toBeCloseTo(world.data.spawn.x + .95)
  const start = sampleGhost(run, -1, out)
  expect(start.x).toBe(world.data.spawn.x)
})

it('round trips signed samples, version, track and model, rejecting malformed or changed data', () => {
  const run = record(17)
  const raw = encodeGhost(run)!
  const value = JSON.parse(raw) as Record<string, unknown>
  expect(value.version).toBe(GHOST_VERSION)
  expect(value.hz).toBe(20)
  expect(decodeGhost(raw, track)).toEqual(run)
  expect(decodeGhost(raw,'Pine Lot')).toBeUndefined()
  for (const patch of [{ version:0 },{ version:2 },{ hz:30 },{ ticks:18 },{ ticks:-1 },{ model:3 },
    { data:'x' },{ data:null },{ extra:true },{ checksum:-1 }]) {
    expect(decodeGhost(JSON.stringify({ ...value, ...patch }), track)).toBeUndefined()
  }
  for (const bad of ['{','null','false','[]',raw.slice(1)]) expect(decodeGhost(bad,track)).toBeUndefined()
})

it('bounds recording, serialized size and decoding before allocation', () => {
  const max = { ...record(6), ticks:GHOST_MAX_TICKS,
    samples:new Int16Array((GHOST_MAX_TICKS / GHOST_STEP + 1) * GHOST_STRIDE) }
  const raw = encodeGhost(max)!
  expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(GHOST_MAX_BYTES)
  expect(decodeGhost(raw.padEnd(GHOST_MAX_BYTES),track)?.ticks).toBe(GHOST_MAX_TICKS)
  expect(decodeGhost(raw.padEnd(GHOST_MAX_BYTES + 1),track)).toBeUndefined()
  expect(encodeGhost({ ...max, ticks:GHOST_MAX_TICKS + 1 })).toBeUndefined()
  const recorder = new GhostRecorder(world,0)
  const car = createVehicleState()
  for (let i = 0; i <= GHOST_MAX_TICKS; i++) recorder.fixedUpdate(car)
  expect(recorder.finish(car)).toBeUndefined()
  expect(record(6,tracks[1]!).track).toBe('Falcon Pass')
})

function trial(save: SaveStore) {
  const events = new EventBus()
  const machine = new StateMachine(events)
  const game = new GameSession(events,save)
  const car = createVehicleState()
  let run = new TrackRun(world,events)
  events.on('state:changed', ({ current }) => {
    if (current === 'LOADING') {
      run = new TrackRun(world,events)
      run.respawn(car)
      game.start(world,'timeTrial')
    }
  })
  machine.transition('MENU')
  const start = () => {
    machine.restart()
    for (let i = 0; i < 360; i++) machine.fixedUpdate()
  }
  const advance = (n: number) => {
    for (let i = 0; i < n; i++) {
      const previous = { ...car }
      car.x += .1
      game.fixedUpdate(previous,car)
    }
  }
  const lap = (delay: number) => {
    start()
    advance(delay)
    for (const gate of world.data.checkpoints) {
      const dx = Math.cos(gate.psi) * .05, dz = -Math.sin(gate.psi) * .05
      const previous = { x:gate.x - dx,z:gate.z - dz }
      Object.assign(car,{ x:gate.x + dx, z:gate.z + dz, psi:gate.psi, vx:12 })
      run.update(previous, car, { throttle:1, steer:0, brake:0, handbrake:false, pause:false, reset:false }, CONFIG.FIXED_DT)
      if (game.fixedUpdate(previous,car)) machine.transition('RESULTS')
    }
    expect(machine.current).toBe('RESULTS')
    expect(run.laps).toBe(1)
  }
  return { game, machine, advance, start, lap, reset: () => run.respawn(car) }
}

it('only a faster completed solo trial replaces the stored ghost for that track', () => {
  const storage = memory()
  const save = new SaveStore(() => storage)
  const test = trial(save)
  test.lap(120)
  const first = storage.getItem(ghostKey(track))
  expect(test.game.ghostResult).toBe('saved')
  test.lap(121)
  test.lap(120)
  expect(storage.getItem(ghostKey(track))).toBe(first)
  test.lap(119)
  expect(test.game.ghostResult).toBe('saved')
  expect(storage.getItem(ghostKey(track))).not.toBe(first)
  const fresh = new SaveStore(() => storage)
  expect(fresh.ghostFor(track)?.ticks).toBe(119 + world.data.checkpoints.length)
  expect(fresh.ghostFor('Pine Lot')).toBeUndefined()
  expect(fresh.data.bests[track]?.timeTrial).toBe(test.game.elapsed)
  test.start()
  test.machine.transition('RESULTS')
  expect(test.game.ghostResult).toBeUndefined()
  expect(save.ghostFor(track)).toEqual(fresh.ghostFor(track))
})

it('uses player render alpha, freezes on pause and rewinds immediately on reset and restart', () => {
  const storage = memory()
  const save = new SaveStore(() => storage)
  save.keepGhost(record(120))
  const { start, advance, game, machine, reset } = trial(save)
  start()
  const first = game.ghostPose(0)!
  const x = first.x
  advance(4)
  expect(game.ghostPose(.5)).toBe(first)
  expect(first.x).toBeCloseTo(x + .35)
  machine.togglePause()
  advance(40)
  expect(game.ghostPose(.9)!.x).toBeCloseTo(x + .35)
  expect(game.elapsed).toBe(4 * CONFIG.FIXED_DT)
  machine.togglePause()
  reset()
  expect(game.restartRequested).toBe(true)
  expect(game.ghostPose(1)!.x).toBe(x)
  start()
  expect(game.restartRequested).toBe(false)
  expect(game.ghostPose(.75)!.x).toBe(x)
  advance(122)
  expect(game.ghostPose(0)).toBeUndefined()
  machine.togglePause()
  expect(game.ghostPose(1)).toBeUndefined()
  machine.togglePause()
  start()
  expect(game.ghostPose(0)!.x).toBe(x)
  game.start(world,'freeDrive')
  expect(game.ghostPose(0)).toBeUndefined()
  game.start(world,'timeTrial','multiplayer')
  expect(game.ghostPose(0)).toBeUndefined()
})

it('isolates damaged or incompatible ghosts and protects both disk keys', () => {
  for (const bad of ['{','{"version":0}','{"version":999}', 'x'.repeat(GHOST_MAX_BYTES+1)]) {
    const disk = memory()
    const store = new SaveStore(() => disk)
    store.configure({ muted:true })
    const profile = disk.getItem(SAVE_KEY)
    disk.setItem(ghostKey(track),bad)
    expect(store.ghostFor(track)).toBeUndefined()
    expect(store.keepGhost(record(20))).toBe('temporary')
    expect(store.ghostFor(track)?.ticks).toBe(20)
    expect(disk.getItem(ghostKey(track))).toBe(bad)
    expect(disk.getItem(SAVE_KEY)).toBe(profile)
  }
})

it('retains the valid run on invalid writes, quota failure and refreshed disk state', () => {
  const disk = memory()
  const store = new SaveStore(() => disk)
  const run = record(80)
  store.keepGhost(run)
  const raw = disk.getItem(ghostKey(track))
  expect(store.keepGhost({ ...run,ticks:1 })).toBe('skipped')
  expect(disk.getItem(ghostKey(track))).toBe(raw)
  const failing = new SaveStore(() => ({ ...disk, setItem:() => { throw Error('quota') } }))
  expect(failing.keepGhost(record(70))).toBe('temporary')
  expect(failing.ghostFor(track)?.ticks).toBe(70)
  expect(disk.getItem(ghostKey(track))).toBe(raw)
  disk.setItem(ghostKey(track), encodeGhost(record(30))!)
  expect(store.keepGhost(record(40))).toBe('skipped')
  expect(store.ghostFor(track)?.ticks).toBe(30)
  expect(store.reset()).toBe(true)
  expect(disk.getItem(ghostKey(track))).toBeNull()
})

it('uses one translucent scene-only car and disposes resources on removal', () => {
  const layer = new GhostCar()
  layer.load(2)
  const body = layer.group.children[0]!
  expect(body).toBeInstanceOf(Mesh)
  if (!(body instanceof Mesh)) throw Error('Missing vehicle')
  expect(body.material).toMatchObject({ transparent:true, depthWrite:false })
  const disposed = vi.spyOn(body.geometry,'dispose')
  layer.update(pose())
  expect(layer.group.visible).toBe(true)
  layer.load(2)
  expect(layer.group.children[0]).toBe(body)
  layer.update(undefined)
  expect(layer.group.visible).toBe(false)
  layer.dispose()
  expect(layer.group.children).toHaveLength(0)
  expect(disposed).toHaveBeenCalledOnce()
})
